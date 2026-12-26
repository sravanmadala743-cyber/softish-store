#!/usr/bin/env python3
import base64
import hashlib
import hmac
import json
import os
import socket
import struct
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

MAX_FILE_BYTES = 5 * 1024 ** 3
CLAMD_SOCKET = "/run/clamav/clamd.ctl"
TICKET_SECRET = os.environ.get("SCAN_TICKET_SECRET", "").encode()
CALLBACK_SECRET = os.environ.get("SCAN_CALLBACK_SECRET", "").encode()
CALLBACK_URL = os.environ.get("SUPABASE_SCAN_RESULT_URL", "")
ALLOWED_HOSTS = {item.strip().lower() for item in os.environ.get("STORAGE_HOST_ALLOWLIST", "").split(",") if item.strip()}
ALLOWED_ORIGINS = {
    "https://softish.store",
    "https://www.softish.store",
    "https://softish-store.pages.dev",
    "http://localhost:5173",
}


def decode_part(value: str) -> bytes:
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


def verify_ticket(ticket: str) -> dict[str, object]:
    try:
        encoded, signature = ticket.split(".", 1)
        expected = hmac.new(TICKET_SECRET, encoded.encode("ascii"), hashlib.sha256).digest()
        if not hmac.compare_digest(expected, decode_part(signature)):
            raise ValueError("Invalid scan authorization.")
        payload = json.loads(decode_part(encoded))
    except Exception as exc:
        raise ValueError("Invalid scan authorization.") from exc
    if not isinstance(payload, dict) or int(payload.get("expiresAt", 0)) < int(time.time()):
        raise ValueError("Scan authorization expired. Start the scan again.")
    if not all(isinstance(payload.get(key), str) for key in ("fileId", "scanId", "downloadUrl", "storageProvider")):
        raise ValueError("Scan authorization is incomplete.")
    size = payload.get("expectedSize")
    if not isinstance(size, int) or size < 1 or size > MAX_FILE_BYTES:
        raise ValueError("The file is outside the scanner size limit.")
    parsed = urlsplit(str(payload["downloadUrl"]))
    if parsed.scheme != "https" or parsed.hostname not in ALLOWED_HOSTS or parsed.username or parsed.password or parsed.port:
        raise ValueError("The scan target is not an approved private storage URL.")
    return payload


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, response, code, message, headers, new_url):
        return None


def current_clamav_version() -> str:
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as client:
        client.settimeout(10)
        client.connect(CLAMD_SOCKET)
        client.sendall(b"zVERSION\0")
        response = client.recv(1024).rstrip(b"\0").decode("utf-8", errors="replace")
    if not response.startswith("ClamAV "):
        raise RuntimeError("ClamAV is not ready.")
    try:
        stamp = response.split("/", 2)[2].strip()
        updated = datetime.strptime(stamp, "%a %b %d %H:%M:%S %Y").replace(tzinfo=timezone.utc)
        age = datetime.now(timezone.utc) - updated
    except (IndexError, ValueError) as exc:
        raise RuntimeError("ClamAV signature age could not be checked.") from exc
    if age < timedelta(minutes=-10) or age > timedelta(hours=48):
        raise RuntimeError("ClamAV signatures are stale; no verdict will be recorded.")
    return response[:160]


def stream_to_clamd(source, expected_size: int) -> tuple[str, str, str]:
    digest = hashlib.sha256()
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as clamd:
        clamd.settimeout(3600)
        clamd.connect(CLAMD_SOCKET)
        clamd.sendall(b"zINSTREAM\0")
        remaining = expected_size
        while remaining:
            chunk = source.read(min(1024 * 1024, remaining))
            if not chunk:
                raise RuntimeError("Storage ended before the expected file size.")
            remaining -= len(chunk)
            digest.update(chunk)
            clamd.sendall(struct.pack("!I", len(chunk)))
            clamd.sendall(chunk)
        if source.read(1):
            raise RuntimeError("Storage returned more bytes than the verified file size.")
        clamd.sendall(struct.pack("!I", 0))
        response = bytearray()
        while len(response) < 4096:
            part = clamd.recv(1024)
            if not part:
                break
            response.extend(part)
            if b"\0" in part:
                break
    scan_result = bytes(response).split(b"\0", 1)[0].decode("utf-8", errors="replace")
    engine_version = current_clamav_version()
    if scan_result.endswith(": OK"):
        return "clean", digest.hexdigest(), engine_version
    if scan_result.endswith(" FOUND") and "Heuristics.Limits.Exceeded" not in scan_result:
        return "infected", digest.hexdigest(), engine_version
    raise RuntimeError("ClamAV did not return a complete verdict within its configured scan limits.")


def scan_private_object(ticket: dict[str, object]) -> dict[str, object]:
    request = urllib.request.Request(str(ticket["downloadUrl"]), method="GET")
    opener = urllib.request.build_opener(NoRedirect)
    try:
        with opener.open(request, timeout=3600) as response:
            content_length = response.headers.get("Content-Length")
            if not content_length or int(content_length) != ticket["expectedSize"]:
                raise RuntimeError("Private storage size did not match the registered file.")
            expected_etag = ticket.get("expectedEtag")
            actual_etag = (response.headers.get("ETag") or "").strip('"')
            if expected_etag and str(expected_etag).strip('"') != actual_etag:
                raise RuntimeError("Private storage integrity metadata changed before scanning.")
            verdict, digest, version = stream_to_clamd(response, int(ticket["expectedSize"]))
    except urllib.error.HTTPError as exc:
        raise RuntimeError(f"Private storage denied the scan download with HTTP {exc.code}.") from None
    return {
        "scanId": ticket["scanId"],
        "fileId": ticket["fileId"],
        "verdict": verdict,
        "byteSize": ticket["expectedSize"],
        "sha256": digest,
        "engineVersion": version,
        "detectedCount": 1 if verdict == "infected" else 0,
    }


def send_callback(result: dict[str, object]) -> None:
    body = json.dumps(result, separators=(",", ":")).encode()
    timestamp = str(int(time.time()))
    signed = timestamp.encode() + b"." + body
    signature = hmac.new(CALLBACK_SECRET, signed, hashlib.sha256).hexdigest()
    request = urllib.request.Request(CALLBACK_URL, data=body, method="POST", headers={
        "Content-Type": "application/json",
        "X-Softish-Timestamp": timestamp,
        "X-Softish-Signature": signature,
    })
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            if response.status not in (200, 202):
                raise RuntimeError("The signed scan result was not accepted by the callback.")
    except urllib.error.HTTPError as exc:
        raise RuntimeError(f"The signed scan-result callback returned HTTP {exc.code}.") from None


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt: str, *args: object) -> None:
        # Keep scan tickets, signed URLs and filenames out of access logs.
        if self.path.split("?", 1)[0] == "/readyz":
            super().log_message(fmt, *args)

    def send_json(self, status: int, payload: dict[str, object], cors: bool = False) -> None:
        body = json.dumps(payload, separators=(",", ":")).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        origin = self.headers.get("Origin", "")
        if cors and origin in ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self) -> None:
        origin = self.headers.get("Origin", "")
        if origin not in ALLOWED_ORIGINS:
            self.send_json(403, {"error": "Origin is not allowed."})
            return
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", origin)
        self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Max-Age", "600")
        self.send_header("Vary", "Origin")
        self.end_headers()

    def do_GET(self) -> None:
        if self.path == "/readyz":
            try:
                version = current_clamav_version()
            except (OSError, RuntimeError) as exc:
                # This endpoint is only published on the loopback interface by
                # the workflow. A short reason helps distinguish a missing
                # daemon from a stale signature database without exposing any
                # credentials or storage URLs.
                self.send_json(503, {"ready": False, "reason": str(exc)[:160]})
                return
            self.send_json(200, {"ready": True, "engine": "ClamAV", "engineVersion": version})
            return
        self.send_json(404, {"error": "Not found."})

    def do_POST(self) -> None:
        if self.path != "/scan":
            self.send_json(404, {"error": "Not found."}, cors=True)
            return
        origin = self.headers.get("Origin", "")
        if origin and origin not in ALLOWED_ORIGINS:
            self.send_json(403, {"error": "Origin is not allowed."})
            return
        stage = "validating scan request"
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length < 1 or length > 16384:
                raise ValueError("Scan request is invalid or too large.")
            request = json.loads(self.rfile.read(length))
            ticket = verify_ticket(str(request.get("ticket", "")))
            stage = "downloading and scanning the private file"
            result = scan_private_object(ticket)
            stage = "recording the signed scan result"
            send_callback(result)
            self.send_json(202, {"accepted": True, "status": result["verdict"]}, cors=True)
        except Exception as exc:
            # The file remains quarantined unless a signed callback records a verdict.
            if isinstance(exc, (RuntimeError, ValueError)):
                safe_detail = str(exc)[:160]
            elif isinstance(exc, urllib.error.URLError):
                safe_detail = "network request failed"
            elif isinstance(exc, (TimeoutError, socket.timeout)):
                safe_detail = "operation timed out"
            else:
                safe_detail = type(exc).__name__
            print(f"Private scan failed while {stage}: {safe_detail}.", flush=True)
            self.send_json(503, {"error": str(exc) if isinstance(exc, ValueError) else "The scan did not complete. The file remains quarantined."}, cors=True)


callback = urlsplit(CALLBACK_URL)
if (not TICKET_SECRET or not CALLBACK_SECRET or hmac.compare_digest(TICKET_SECRET, CALLBACK_SECRET)
        or not ALLOWED_HOSTS or callback.scheme != "https" or not callback.hostname
        or not callback.hostname.endswith(".supabase.co") or callback.username or callback.password
        or callback.port or callback.query or callback.fragment
        or callback.path != "/functions/v1/scan-submission-file-result"):
    raise SystemExit("Scanner secrets and the approved storage host list must be configured.")

ThreadingHTTPServer(("0.0.0.0", int(os.environ.get("PORT", "8080"))), Handler).serve_forever()
