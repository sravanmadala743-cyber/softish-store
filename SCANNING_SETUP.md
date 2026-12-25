# Private upload screening with free GitHub Actions runners

Softish can use ClamAV to screen new installer, archive and release files. The scanner code runs in a temporary GitHub-hosted runner for the public `softish-store` repository. This avoids adding a paid cloud service or enabling Google Cloud billing.

**This is a queued scan, not an instant check.** GitHub Actions checks the queue every five minutes at minimum; scheduled jobs can start later. Large archives take longer to scan. Until a signed clean result returns, files remain private and cannot publish. A clean ClamAV result is not a guarantee that a file is harmless.

GitHub receives the file bytes during scanning. The workflow does not upload files as build artifacts or retain them after its runner is discarded. The scan runner obtains a short-lived URL from the private B2 or Supabase Storage bucket, streams the file through ClamAV, calculates SHA-256 and sends only the signed scan result back to Supabase. This is a file-processing disclosure for publishers and is stated in the upload consent.

## Workflow

1. The publisher uploads the file to private Backblaze B2 or the existing private Supabase bucket. The database row remains quarantined.
2. Supabase creates a scan queue item only after checking the publisher, file ownership and screening consent.
3. The GitHub Actions workflow checks for queued work every five minutes. It starts the ClamAV container only when a file is waiting.
4. The runner requests one file at a time from the private Edge Function. Supabase claims the row, creates a one-hour signed storage URL, and returns it inside a short-lived HMAC ticket.
5. ClamAV streams the file from storage. It does not execute the submitted binary and does not put the upload in a workflow artifact.
6. The runner sends the verdict to Supabase with a separate HMAC signature. Supabase checks the active scan ID, size, hash, signature and verdict. Only a clean result can publish a new listing or release.
7. Failed, interrupted, stale, flagged or incomplete scans remain private. Publishers can retry an incomplete scan from the dashboard.

## Free hosting limits

GitHub-hosted standard runners are free for public repositories. No Google Cloud project, Cloud Run service, billing account or paid scanner host is required. This setup is still subject to GitHub Actions availability and policy. Scheduled runs can be delayed; GitHub may disable scheduled workflows in an inactive public repository. The workflow can also be started manually from the repository's **Actions** tab.

The runner has finite time, memory, disk and network capacity. The upload size limit remains 5 GiB per file and 20 GiB per submission, but that does not mean every 5 GiB package will finish scanning. ClamAV can reject deeply nested or oversized archives; runner timeouts, stale signatures and network failures also leave the file quarantined. Softish does not certify uploads as malware-free.

## Configure the shared secrets

Create three separate random values, each at least 32 random bytes. In PowerShell, generate them locally without pasting them into chat:

```powershell
# Compatible with Windows PowerShell 5.1 and PowerShell 7.
$scanRng = [System.Security.Cryptography.RandomNumberGenerator]::Create()

$scanBytes = New-Object byte[] 32
$scanRng.GetBytes($scanBytes)
$scanTicketSecretValue = ([BitConverter]::ToString($scanBytes)).Replace('-', '').ToLowerInvariant()

$scanBytes = New-Object byte[] 32
$scanRng.GetBytes($scanBytes)
$scanCallbackSecretValue = ([BitConverter]::ToString($scanBytes)).Replace('-', '').ToLowerInvariant()

$scanBytes = New-Object byte[] 32
$scanRng.GetBytes($scanBytes)
$scanWorkerSecretValue = ([BitConverter]::ToString($scanBytes)).Replace('-', '').ToLowerInvariant()

$scanRng.Dispose()
```

If you open a new PowerShell window, generate the values there again; variables from another window are not available. To display them locally for pasting, run:

```powershell
"SCAN_TICKET_SECRET=$scanTicketSecretValue"
"SCAN_CALLBACK_SECRET=$scanCallbackSecretValue"
"SCAN_WORKER_SECRET=$scanWorkerSecretValue"
```

Add the same values in both places:

### Supabase Edge Function secrets

In the Softish Supabase project, open **Project Settings → Edge Functions → Secrets** and add:

| Name | Value |
| --- | --- |
| `SCAN_TICKET_SECRET` | `$scanTicketSecretValue` |
| `SCAN_CALLBACK_SECRET` | `$scanCallbackSecretValue` |
| `SCAN_WORKER_SECRET` | `$scanWorkerSecretValue` |

### GitHub Actions repository secrets

Open the repository's **Settings → Secrets and variables → Actions → New repository secret** and create the same three names and values:

- `SCAN_TICKET_SECRET`
- `SCAN_CALLBACK_SECRET`
- `SCAN_WORKER_SECRET`

Do not put these values in a `VITE_` variable, `.env` file, issue, workflow output, or source code. The Backblaze credentials stay in Supabase Edge Function secrets only; GitHub Actions receives only the short-lived signed URL for the single file it is scanning.

The `SCAN_TICKET_SECRET` and `SCAN_CALLBACK_SECRET` values must each be unique and must not equal `SCAN_WORKER_SECRET`.

## Supabase migration and function deployment

The production migration history has older local/remote version mismatches. The new migration was applied in a reviewed transaction and recorded as applied; do not reset the database or blindly run `supabase db push`. It preserves existing files and purchase records, adds scan result safeguards, and adds a private queue for pending publisher releases. Reconcile the older history separately before a future bulk migration push.

With the Supabase CLI linked to the correct project, deploy:

```bash
supabase functions deploy scan-service-status --project-ref nxkbvlifcveobynwviin
supabase functions deploy scan-submission-file --project-ref nxkbvlifcveobynwviin
supabase functions deploy scan-next-submission-file --project-ref nxkbvlifcveobynwviin --no-verify-jwt
supabase functions deploy scan-submission-file-result --project-ref nxkbvlifcveobynwviin --no-verify-jwt
supabase functions deploy begin-submission-upload --project-ref nxkbvlifcveobynwviin
supabase functions deploy b2-submission-upload --project-ref nxkbvlifcveobynwviin
supabase functions deploy register-submission-file --project-ref nxkbvlifcveobynwviin
supabase functions deploy submit-submission --project-ref nxkbvlifcveobynwviin
supabase functions deploy publish-product-release --project-ref nxkbvlifcveobynwviin
```

The two worker endpoints have JWT verification disabled at the gateway because they authenticate with dedicated HMAC or worker secrets. The publisher-facing functions retain JWT verification. `scan-submission-file-result` still verifies a time-bounded HMAC before recording any verdict. `scan-next-submission-file` checks the worker secret before issuing a ticket.

## Test and activate

1. Confirm all three secrets are present in Supabase and GitHub Actions. Use different values for each.
2. Apply the migration and deploy the functions above.
3. Open **Actions → Screen private software uploads → Run workflow** once. A run with no pending files should exit without building the scanner.
4. Create a private test submission using a harmless file. Confirm it stays unavailable while queued.
5. Use the EICAR anti-malware test file to confirm ClamAV flags it and it remains private. Never publish EICAR.
6. Test an upload larger than 50 MiB, a retry, an interrupted worker run, and a 1 GiB or larger file where available. Verify status through the publisher dashboard.
7. Confirm a signed clean callback auto-publishes an eligible new listing or release. Confirm an unauthorized worker call, invalid signature, changed file size/hash and unauthorized download fail.
8. Check the workflow's logs. They should contain only generic queue and scan outcomes, never filenames, signed URLs, tickets, or secret values.

The workflow, migration and Edge Functions are deployed. The next verification is a real harmless publisher upload followed by a successful workflow run and authorized status check. No upload-to-verdict scan has been demonstrated yet. Do not call scanning tested until that run succeeds.
