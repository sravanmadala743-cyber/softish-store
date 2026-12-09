#!/bin/sh
set -eu

if [ -z "${CLAMAV_SCANNER_TOKEN:-}" ]; then
  echo "CLAMAV_SCANNER_TOKEN must be set" >&2
  exit 1
fi

runuser -u clamav -- freshclam --stdout --verbose
runuser -u clamav -- freshclam --daemon --checks=12 --stdout --verbose &
runuser -u clamav -- clamd --config-file=/etc/clamav/clamd.conf

ready=0
for attempt in $(seq 1 90); do
  if python3 -c 'import socket; s=socket.socket(socket.AF_UNIX); s.settimeout(1); s.connect("/run/clamav/clamd.ctl"); s.sendall(b"zPING\0"); r=s.recv(64); s.close(); raise SystemExit(0 if b"PONG" in r else 1)' >/dev/null 2>&1; then
    ready=1
    break
  fi
  sleep 2
done

if [ "$ready" -ne 1 ]; then
  echo "ClamAV did not become ready with its signature database" >&2
  exit 1
fi

exec runuser -u clamav -- python3 /app/service.py
