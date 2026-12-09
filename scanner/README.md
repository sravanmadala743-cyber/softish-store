# Softish private ClamAV scanner

This small container runs ClamAV with its official signature database and exposes an authenticated HTTPS scanning API. It is separate from GitHub Pages and Supabase because the ClamAV database and engine need substantially more memory than a Supabase Edge Function provides. The service streams request bytes directly to ClamAV over a local Unix socket and does not save uploaded files to disk.

## What it checks

- Authenticates `/scan` and `/readyz` with a bearer token.
- Accepts only raw `application/octet-stream` uploads up to 50 MiB.
- Checks each file with ClamAV and returns a SHA-256 digest and engine/database version.
- Fails closed when the daemon is unavailable, the signature database is over 48 hours old, a scan limit is exceeded, or a complete verdict is missing.
- Does not expose ClamAV's unauthenticated socket outside the container.

ClamAV is free and open source. The scanner still needs a host. ClamAV documentation recommends 4 GiB of RAM for its standard signatures; a hosting provider may charge for the container even though ClamAV itself is free. Cloud Run has a usage-based free tier, but requires a Google Cloud billing account and usage beyond the free allowance can cost money.

## Deploy to Google Cloud Run

Install and authenticate the Google Cloud CLI, create/select a Google Cloud project, enable Cloud Run and Cloud Build, and attach a billing account. Create a long random token locally, store it in Google Secret Manager as `softish-clamav-token`, and grant the Cloud Run runtime service account access to that secret. Do not put the token in this repository or a `VITE_` variable.

From the repository root, deploy the `scanner/` container with at least 4 GiB of memory, 1 vCPU, concurrency 1 and a request timeout of 300 seconds. Allow unauthenticated HTTP routing at the Cloud Run layer because Supabase Edge Functions cannot use this project's Google IAM identity; the service itself still requires the bearer token for readiness and scan requests. Cloud Run supplies HTTPS. Never expose port 3310; it is not used by this gateway.

Example deployment command (replace the region and project as needed):

```sh
gcloud run deploy softish-clamav-scanner \
  --source scanner \
  --region us-central1 \
  --memory 4Gi \
  --cpu 1 \
  --concurrency 1 \
  --timeout 300 \
  --max-instances 1 \
  --allow-unauthenticated \
  --set-secrets CLAMAV_SCANNER_TOKEN=softish-clamav-token:latest
```

Wait for the first revision to finish downloading signatures and become ready. Test `GET /healthz` for service availability. Do not test scan results with publisher binaries; use the standard harmless EICAR test signature if a scan test is required.

## Connect Supabase

In the Supabase Dashboard, open **Edge Functions → Secrets** for project `nxkbvlifcveobynwviin` and add:

- `CLAMAV_SCANNER_URL` — the HTTPS Cloud Run service URL, without a trailing path.
- `CLAMAV_SCANNER_TOKEN` — the same random token stored in Google Secret Manager.

Deploy the database migration and the updated `begin-submission-upload`, `register-submission-file`, `submit-submission`, `scan-submission-file`, and `moderate-submission` Edge Functions. The form checks the scanner readiness endpoint before accepting an upload. The normal review flow then runs ClamAV automatically and publishes a listing only after every file receives a clean scan. Administrators can reject submissions or suspend/remove published listings, but cannot approve listings manually.

## Operations

Keep the Cloud Run service on HTTPS, keep its bearer token private, monitor its logs for errors and update failures, and review usage/billing. Freshclam refreshes signatures up to twelve times per day. Readiness blocks clean verdicts if the loaded signature database is older than 48 hours. Scan limit detections are treated as incomplete and cannot publish a listing.

ClamAV detects known signatures and heuristics; a clean result is not a promise that software is harmless. Softish does not publish installer downloads in this milestone, and scanned installer files remain in private Supabase quarantine.
