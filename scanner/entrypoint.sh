#!/bin/sh
set -eu

: "${SCAN_TICKET_SECRET:?SCAN_TICKET_SECRET is required}"
: "${SCAN_CALLBACK_SECRET:?SCAN_CALLBACK_SECRET is required}"
: "${SUPABASE_SCAN_RESULT_URL:?SUPABASE_SCAN_RESULT_URL is required}"
: "${STORAGE_HOST_ALLOWLIST:?STORAGE_HOST_ALLOWLIST is required}"

# This runner handles one queued file and is then destroyed, so download the
# official definitions once before starting clamd. Keep FreshClam output in the
# container log: a failed or stalled mirror update must be diagnosable in the
# GitHub Actions job, and must never be bypassed.
echo "Refreshing ClamAV signature databases..."
freshclam --stdout
echo "ClamAV signatures downloaded; starting the scan daemon."
clamd --config-file=/etc/clamav/clamd.conf &

tries=0
until [ -S /run/clamav/clamd.ctl ]; do
  tries=$((tries + 1))
  if [ "$tries" -gt 120 ]; then
    echo "ClamAV did not create its local socket. Recent daemon log:" >&2
    cat /var/log/clamav/clamd.log >&2 2>/dev/null || true
    exit 1
  fi
  sleep 1
done

exec python3 /app/service.py
