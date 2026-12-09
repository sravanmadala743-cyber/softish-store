#!/usr/bin/env python3
import hashlib
import hmac
import json
import os
import socket
import struct
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

MAX_FILE_BYTES = 50 * 1024 * 1024
CLAMD_SOCKET = "/run/clamav/clamd.ctl"
TOKEN = os.environ.get("CLAMAV_SCANNER_TOKEN", "").encode("utf-8")


def clamd_command(command: bytes) -> bytes:
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as client:
        client.settimeout(10)
        client.connect(CLAMD_SOCKET)
        client.sendall(b"z" + command + b"\0")
        return client.recv(1024).rstrip(b"\0")


def read_scan_response(client: socket.socket) -> bytes:
    response = bytearray()
    while len(response) < 4096:
        part = client.recv(1024)
        if not part:
            break
        response.extend(part)
        if b"\0" in part:
            break
    return bytes(response).split(b"\0", 1)[0]


def signatures_are_current(version: str) -> bool:
    try:
        signature_date = version.split("/", 2)[2].strip()
        updated_at = datetime.strptime(signature_date, "%a %b %d %H:%M:%S %Y").replace(tzinfo=timezone.utc)
        age = datetime.now(timezone.utc) - updated_at
        return timedelta(minutes=-10) <= age <= timedelta(hours=48)
    except (IndexError, ValueError):
        return False


def scan_stream(handler: BaseHTTPRequestHandler, content_length: int) -> tuple[str, str, str]:
    digest = hashlib.sha256()
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as clamd:
        clamd.settimeout(120)
        clamd.connect(CLAMD_SOCKET)
        clamd.sendall(b"zINSTREAM\0")
        remaining = content_length
        while remaining:
            chunk = handler.rfile.read(min(64 * 1024, remaining))
            if not chunk:
                raise ValueError("Request body ended before the declared file size.")
            remaining -= len(chunk)
            digest.update(chunk)
            clamd.sendall(struct.pack("!I", len(chunk)))
            clamd.sendall(chunk)
        clamd.sendall(struct.pack("!I", 0))
        scan_result = read_scan_response(clamd).decode("utf-8", errors="replace")
    engine_version = clamd_command(b"VERSION").decode("utf-8", errors="replace")

    if scan_result.endswith(": OK"):
        if not signatures_are_current(engine_version):
            raise RuntimeError("The ClamAV signature database is stale or unreadable.")
        return "clean", digest.hexdigest(), engine_version[:160]
    if "Heuristics.Limits.Exceeded" in scan_result:
        return "error", digest.hexdigest(), engine_version[:160]
    if scan_result.endswith(" FOUND"):
        if not signatures_are_current(engine_version):
            raise RuntimeError("The ClamAV signature database is stale or unreadable.")
        return "infected", digest.hexdigest(), engine_version[:160]
    raise RuntimeError("ClamAV did not return a complete clean or infected verdict.")


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt: str, *args: object) -> None:
        # Keep request paths and bodies out of the service logs.
        if self.path.split("?", 1)[0] not in ("/healthz", "/readyz", "/scan"):
            return
        super().log_message(fmt, *args)

    def respond(self, status: int, payload: dict[str, object]) -> None:
        body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def authorized(self) -> bool:
        provided = self.headers.get("Authorization", "").removeprefix("Bearer ").encode("utf-8")
        return bool(TOKEN) and hmac.compare_digest(provided, TOKEN)

    def do_GET(self) -> None:
        path = urlsplit(self.path).path
        if path == "/healthz":
            self.respond(200, {"healthy": True})
            return
        if path != "/readyz":
            self.respond(404, {"error": "Not found."})
            return
        if not self.authorized():
            self.respond(401, {"error": "Unauthorized."})
            return
        try:
            ping = clamd_command(b"PING").decode("utf-8", errors="replace")
            version = clamd_command(b"VERSION").decode("utf-8", errors="replace")
            if ping != "PONG" or not version.startswith("ClamAV ") or not signatures_are_current(version):
                raise RuntimeError("ClamAV is not ready.")
        except Exception:
            self.respond(503, {"ready": False})
            return
        self.respond(200, {"ready": True, "engineVersion": version[:160]})

    def do_POST(self) -> None:
        if urlsplit(self.path).path != "/scan":
            self.respond(404, {"error": "Not found."})
            return
        if not self.authorized():
            self.respond(401, {"error": "Unauthorized."})
            return
        if self.headers.get("Content-Type", "").split(";", 1)[0].strip().lower() != "application/octet-stream":
            self.respond(415, {"error": "Use application/octet-stream."})
            return
        try:
            content_length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self.respond(400, {"error": "A valid Content-Length is required."})
            return
        if content_length < 1 or content_length > MAX_FILE_BYTES:
            self.respond(413, {"error": "Files must be between 1 byte and 50 MiB."})
            return
        try:
            verdict, sha256, engine_version = scan_stream(self, content_length)
        except Exception:
            self.respond(503, {"error": "ClamAV could not complete this scan."})
            return
        payload: dict[str, object] = {
            "verdict": verdict,
            "sha256": sha256,
            "engineVersion": engine_version,
        }
        if verdict == "infected":
            payload["detection"] = "ClamAV threat signature matched"
        self.respond(200, payload)


if not TOKEN:
    raise SystemExit("CLAMAV_SCANNER_TOKEN must be set")

server = ThreadingHTTPServer(("0.0.0.0", int(os.environ.get("PORT", "8080"))), Handler)
server.serve_forever()
