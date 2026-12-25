#!/bin/sh
set -eu

: "${SCAN_TICKET_SECRET:?SCAN_TICKET_SECRET is required}"
: "${SCAN_CALLBACK_SECRET:?SCAN_CALLBACK_SECRET is required}"
: "${SUPABASE_SCAN_RESULT_URL:?SUPABASE_SCAN_RESULT_URL is required}"
: "${STORAGE_HOST_ALLOWLIST:?STORAGE_HOST_ALLOWLIST is required}"

# Refresh signatures before accepting scan jobs. FreshClam keeps them current
# and notifies clamd to reload after subsequent updates.
freshclam --quiet
freshclam --daemon --checks=12 --user=clamav &
clamd --config-file=/etc/clamav/clamd.conf &

tries=0
until [ -S /run/clamav/clamd.ctl ]; do
  tries=$((tries + 1))
  if [ "$tries" -gt 120 ]; then echo "ClamAV did not create its local socket" >&2; exit 1; fi
  sleep 1
done

exec python /app/service.py
