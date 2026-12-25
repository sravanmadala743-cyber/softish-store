# Backblaze B2 storage setup

Softish keeps Supabase for Auth, PostgreSQL, RLS, Edge Functions, listing artwork, and existing installer objects. New distribution files use the private Backblaze B2 bucket `softish-downloads` through its S3-compatible API. Existing Supabase files are not copied, deleted, or rewritten; their download path remains supported.

The implementation uses owner-scoped object keys under `publishers/<publisher UUID>/<submission UUID>/<random UUID>`, private bucket objects, browser-direct multipart uploads, short-lived signed part and download URLs, server-side object validation, and the existing authenticated entitlement checks. Default limits are 5 GiB per file, 20 GiB per submission, 64 MiB parts, and a 48-hour resumable session. Supabase artwork remains unchanged.

## B2 bucket and application key

The configured bucket details are:

- Bucket: `softish-downloads`
- Region: `us-east-005`
- S3 endpoint: `https://s3.us-east-005.backblazeb2.com`
- Object access: private; do not enable public access or a public download URL

In Backblaze, open **Buckets → softish-downloads** and verify its region and private access setting. Create a dedicated application key restricted to this bucket and the `publishers/` name prefix. Grant only the operations needed by the integration: read files, write files (including multipart part listing/completion), and delete files for publisher deletion and abandoned-session cleanup. Do not grant account-wide bucket listing or account administration. Keep the key ID and application key private; the application key is shown only at creation.

Backblaze documents the regional S3 endpoint pattern, S3-compatible API, multipart operations and signed URL support in its [S3 API documentation](https://www.backblaze.com/docs/cloud-storage-call-the-s3-compatible-api), [multipart upload documentation](https://www.backblaze.com/docs/cloud-storage-s3-compatible-api) and [application key guide](https://www.backblaze.com/docs/cloud-storage-s3-compatible-app-keys).

## Supabase Edge Function secrets

In the Supabase project `nxkbvlifcveobynwviin`, open **Project Settings → Edge Functions → Secrets** and set these server-only values:

| Secret | Value |
| --- | --- |
| `B2_ENDPOINT` | `https://s3.us-east-005.backblazeb2.com` |
| `B2_REGION` | `us-east-005` |
| `B2_BUCKET_NAME` | `softish-downloads` |
| `B2_APPLICATION_KEY_ID` | The restricted B2 application key ID |
| `B2_APPLICATION_KEY` | The corresponding B2 application key |

Never put the two key values in `.env`, Vite variables, GitHub Actions variables, source control, browser storage, or a database field. Do not paste them into chat. Supabase Edge Function secrets are read server-side at runtime; see the [Supabase Edge Function secrets guide](https://supabase.com/docs/guides/functions/secrets).

Optional server-side limit overrides are `B2_MAX_FILE_SIZE_BYTES` (default `5368709120`), `B2_MAX_SUBMISSION_SIZE_BYTES` (default `21474836480`), and `B2_MULTIPART_PART_SIZE_BYTES` (default `67108864`). The public `VITE_B2_MAX_*` variables only set the form's displayed limits; server-side limits remain authoritative.

## Bucket CORS

The browser uploads multipart parts directly to B2 using short-lived signed `PUT` URLs, so the bucket must permit those browser requests. Configure this CORS policy on the B2 bucket. It allows only the current production domain, its `www` host, the legacy Pages origin, and local Vite development. Remove any origin the project no longer uses.

```json
{
  "CORSRules": [
    {
      "AllowedOrigins": [
        "https://softish.store",
        "https://www.softish.store",
        "https://softish-store.pages.dev",
        "https://sravanmadala743-cyber.github.io",
        "http://localhost:5173"
      ],
      "AllowedMethods": ["PUT"],
      "AllowedHeaders": ["content-type"],
      "MaxAgeSeconds": 3600
    }
  ]
}
```

Use the bucket's CORS settings in Backblaze if available, or the S3-compatible `PutBucketCors` API with an authorized B2 key. If using AWS CLI, save the JSON as `b2-cors.json` and run this from PowerShell; enter the B2 key only in the local environment, never in the command text or repository:

```powershell
$env:AWS_ACCESS_KEY_ID = Read-Host "B2 application key ID"
$secureKey = Read-Host "B2 application key" -AsSecureString
$env:AWS_SECRET_ACCESS_KEY = [System.Net.NetworkCredential]::new('', $secureKey).Password
aws s3api put-bucket-cors `
  --bucket "softish-downloads" `
  --endpoint-url "https://s3.us-east-005.backblazeb2.com" `
  --cors-configuration file://b2-cors.json
Remove-Item Env:AWS_ACCESS_KEY_ID
Remove-Item Env:AWS_SECRET_ACCESS_KEY
Remove-Variable secureKey
```

Some restricted application keys cannot update bucket configuration. If `PutBucketCors` is denied, use Backblaze's bucket settings or a temporary administrative key only from the owner's machine, then revoke that temporary key. The runtime key still needs only object-level access.

## Production deployment sequence

1. Confirm bucket region, private access, restricted key, and CORS.
2. Confirm all five required secrets in Supabase Edge Function Secrets.
3. Inspect remote migration history. The connected production history contains the existing marketplace migrations with differing local filename timestamps; do not run a blind `supabase db push` or reset production.
4. Apply only `supabase/migrations/20261213210000_backblaze_b2_storage.sql` using the connected Supabase migration integration. It adds B2 metadata and resumable-session state while preserving historical rows as `storage_provider = 'supabase'`.
5. Deploy `b2-submission-upload`, `register-submission-file`, `submit-submission`, and `download-purchased-product` with JWT verification enabled.
6. Verify the authenticated upload status reports B2 configured, then build and deploy the frontend to Pages.
7. Use a test publisher and test product to verify a real multipart upload and authorized/unauthorized download before describing B2 as active.

The frontend automatically selects B2 when the server reports all required secrets are valid. It does not use an activation toggle. Until secrets are configured, the existing Supabase upload path remains available within its 50 MiB per-file and 200 MiB per-submission limits. Once configured, new distribution files use B2; banner, icon, and screenshot images remain in Supabase Storage.

## Upload, resume, and download behavior

- Browser files are split into multipart parts and sent directly to B2, not proxied through an Edge Function.
- The authenticated Edge Function checks publisher ownership, allowed submission state, file size, current session and submission quota before issuing short-lived URLs.
- A retry asks B2 for its authoritative uploaded part list and resumes missing parts. Upload progress comes from the browser's actual network events.
- Completion checks every part, server-observed size, object metadata, expected key ownership, content type and file signature before registering the file in PostgreSQL.
- Publishers can attach multiple packages to one product and tag each package for the operating systems it supports, such as a Windows installer and a macOS archive. The product's declared operating systems and every package tag are checked together before publication.
- The product page lists each available package by filename, supported platforms and size. It does not sign a batch of URLs or silently choose the first file; a 60-second URL is minted only after the buyer chooses a package and the backend rechecks product visibility, ownership and any required entitlement.
- The existing Supabase Storage download path remains available for older files; no object migration is required.
- File signature checks validate format and metadata; they are not malware scanning and do not establish that a binary is safe.

For clear releases, upload one ready-to-run installer or archive per platform build. Keep the version number consistent across packages in a release and make sure each package includes everything the selected platform needs. Buyers choose the file matching their OS. Softish currently uses one version per listing and does not create incremental patches or manage Butler-style build channels.

## Verification checklist

Before treating production activation as complete, verify:

- A small archive and an archive larger than 50 MiB upload and register in B2.
- An interrupted upload resumes after the same file is reselected; a failed part can retry.
- A 5 GiB test upload succeeds when practical, and multiple files cannot exceed 20 GiB per submission.
- Another publisher cannot list, resume, complete, delete, or download the first publisher's object.
- A signed download is issued only after the existing visibility/entitlement checks and expires after 60 seconds.
- A pre-existing Supabase-hosted file still downloads through its old path.
- Gumroad external checkout behavior is unchanged.

Local unit tests and a production build do not prove a live B2 upload. The actual B2 activation report must state which live upload and download checks were completed.

## Recovery and lifecycle

Do not delete the existing Supabase bucket or original files. If an upload session is abandoned, it expires after 48 hours; the Edge Function cleans up stale sessions on later upload activity, and B2's lifecycle rule should also abort incomplete multipart uploads after seven days. Keep the B2 secrets available as long as any published file is stored in B2, because the same credentials authorize existing B2 downloads.

The safe rollback is to redeploy the previous frontend while retaining the B2-aware download and publishing functions and the database migration. Do not remove B2 credentials, revert the migration, or deploy a download function that only knows Supabase while any product references B2. Existing purchase history, entitlements, product IDs and Supabase storage objects are not changed by this migration.

B2 storage and request charges are governed by Backblaze's current plan and usage; Supabase Edge Function/database usage remains separate. Check Backblaze's current [pricing and usage terms](https://www.backblaze.com/cloud-storage/pricing) before publishing large libraries.
