#!/usr/bin/env python3
"""Minimal GitHub Actions queue client. Never prints signed URLs or scan tickets."""

import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

QUEUE_URL = os.environ.get("SUPABASE_SCAN_NEXT_URL", "")
WORKER_SECRET = os.environ.get("SCAN_WORKER_SECRET", "")
TICKET_PATH = Path(os.environ.get("RUNNER_TEMP", "/tmp")) / "softish-private-scan-ticket.json"
LOCAL_SCANNER_URL = "http://127.0.0.1:8080/scan"


def post_json(url: str, body: dict[str, object], timeout: int = 30) -> dict[str, object]:
    request = urllib.request.Request(
        url,
        data=json.dumps(body, separators=(",", ":")).encode(),
        method="POST",
        headers={
            "Authorization": f"Bearer {WORKER_SECRET}",
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.loads(response.read(16_384))
    except Exception as exc:
        # urllib exceptions can contain the request URL. Never print them.
        raise RuntimeError("Private scan request failed.") from exc


def require_configuration() -> None:
    if not QUEUE_URL.startswith("https://") or not WORKER_SECRET:
        raise RuntimeError("The private scan queue is not configured.")


def write_ticket(ticket: str) -> None:
    TICKET_PATH.parent.mkdir(parents=True, exist_ok=True)
    descriptor = os.open(TICKET_PATH, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(descriptor, "w", encoding="utf-8") as output:
        json.dump({"ticket": ticket}, output, separators=(",", ":"))


def read_ticket() -> str:
    payload = json.loads(TICKET_PATH.read_text(encoding="utf-8"))
    ticket = payload.get("ticket")
    if not isinstance(ticket, str) or len(ticket) > 24_000:
        raise RuntimeError("The private scan ticket is missing or invalid.")
    return ticket


def write_has_work(value: bool) -> None:
    output_path = os.environ.get("GITHUB_OUTPUT")
    if output_path:
        with open(output_path, "a", encoding="utf-8") as output:
            output.write(f"has_work={'true' if value else 'false'}\n")


def peek() -> None:
    result = post_json(QUEUE_URL, {"action": "peek"})
    available = result.get("status") == "available"
    if not available and result.get("status") != "empty":
        raise RuntimeError("The private scan queue returned an unexpected response.")
    write_has_work(available)
    print("A private file is queued." if available else "No private file is queued.")


def claim() -> tuple[str, str, str] | None:
    result = post_json(QUEUE_URL, {"action": "next"})
    if result.get("status") == "empty":
        print("The scan queue is empty.")
        return None
    ticket = result.get("ticket")
    file_id = result.get("fileId")
    scan_id = result.get("scanId")
    if result.get("status") != "scan" or not all(isinstance(value, str) for value in (ticket, file_id, scan_id)):
        raise RuntimeError("The private scan queue returned an incomplete ticket.")
    write_ticket(ticket)
    return ticket, file_id, scan_id


def mark_failed(file_id: str, scan_id: str) -> None:
    post_json(QUEUE_URL, {"action": "failed", "fileId": file_id, "scanId": scan_id})


def scan() -> None:
    claimed = claim()
    if not claimed:
        return
    ticket, file_id, scan_id = claimed
    request = urllib.request.Request(
        LOCAL_SCANNER_URL,
        data=json.dumps({"ticket": ticket}, separators=(",", ":")).encode(),
        method="POST",
        headers={"Content-Type": "application/json", "Cache-Control": "no-store"},
    )
    try:
        with urllib.request.urlopen(request, timeout=3600) as response:
            result = json.loads(response.read(16_384))
            if response.status != 202 or result.get("accepted") is not True:
                raise RuntimeError("ClamAV did not accept the private scan.")
        print("The private scan completed and its signed result was submitted.")
    except Exception as exc:
        try:
            mark_failed(file_id, scan_id)
        except Exception as callback_error:
            raise RuntimeError("The scan stopped; the file remains quarantined and will be retried after the stale-claim window.") from callback_error
        raise RuntimeError("The scan did not complete; the file remains quarantined and can be retried.") from exc
    finally:
        TICKET_PATH.unlink(missing_ok=True)


def fail_unprocessed() -> None:
    if not TICKET_PATH.exists():
        return
    # Decode only the public IDs from the signed payload. The Edge Function
    # accepts the failure update only when both IDs match the active claim.
    import base64

    try:
        ticket = read_ticket()
        encoded = ticket.split(".", 1)[0]
        decoded = base64.urlsafe_b64decode(encoded + "=" * (-len(encoded) % 4))
        payload = json.loads(decoded)
        file_id, scan_id = payload.get("fileId"), payload.get("scanId")
        if isinstance(file_id, str) and isinstance(scan_id, str):
            mark_failed(file_id, scan_id)
    except Exception:
        # Leave the database row quarantined. The worker will reclaim stale claims.
        print("The interrupted scan remains quarantined for a later retry.")
    finally:
        TICKET_PATH.unlink(missing_ok=True)


def main() -> None:
    require_configuration()
    if len(sys.argv) != 2 or sys.argv[1] not in {"peek", "scan", "fail"}:
        raise RuntimeError("Use peek, scan or fail.")
    {"peek": peek, "scan": scan, "fail": fail_unprocessed}[sys.argv[1]]()


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        # Do not print exception objects: they may include signed storage URLs.
        print(str(exc))
        sys.exit(1)
