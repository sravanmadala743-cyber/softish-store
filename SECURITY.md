# Security and distribution boundaries

- The browser contains only the Supabase URL and publishable key. Service-role credentials are never compiled into Vite assets.
- Every public-schema table has RLS. Publisher submissions and wishlist records are scoped to `auth.uid()`. Only active approved product metadata is readable through the catalogue policy.
- Submission files use a private quarantine bucket. Owners can upload into only their own submission namespace; object names use a fresh UUID and Storage `UPDATE` is not granted, preventing overwrite. Owners and authorized moderators can inspect private objects; anonymous reads are not permitted.
- Optional publisher media includes one banner (8 MiB maximum), one icon (2 MiB maximum), and up to eight screenshots (8 MiB each), all signature-checked PNG, JPEG, or WebP. Artwork and installers remain in private quarantine until every file has a clean ClamAV scan. The automated database function promotes artwork and publishes listing metadata together; the administrator interface has no approval action. No browser write policy exists for the public-read artwork bucket.
- Edge Functions verify the user JWT, resolve the user with Supabase Auth, and use the server-side service role only after checking ownership or administrator membership.
- The server validates supported suffixes and recognized file signatures, enforces 50 MiB per-file and 200 MiB per-submission limits, and calculates SHA-256. The browser-supplied MIME type is not trusted; the registered type is derived server-side.
- The ClamAV gateway in `scanner/` streams files to a local `clamd` Unix socket, checks the file hash, and does not write the uploaded contents to disk. The gateway must be hosted behind HTTPS and configured with a private bearer token. Do not expose the unauthenticated ClamAV daemon port. The Supabase integration remains fail-closed until the endpoint and token are configured as server-side Function Secrets.
- A clean ClamAV result is not a guarantee that a file is harmless. The configured daemon flags files that exceed scan limits; incomplete and unavailable scans stay quarantined and cannot trigger publication. No customer installer download handler is enabled.
- Admin role assignment is an out-of-band database operation. Admin moderation is protected by both an Edge Function role check and database-side role validation; users cannot approve themselves.
- Moderation actions create audit records. Owners can read only their own private submissions and cannot mutate review states.

## Not yet provided

Softish does not process payments or create paid purchase entitlements. Paid listings link to publisher-managed Gumroad product pages; Gumroad owns checkout, payment confirmation and delivery. Softish receives no Gumroad webhook or sale record and cannot verify what Gumroad delivered. The private binary screened by Softish is not linked to or verified against the file hosted on Gumroad. This store does not claim a product is malware-free. Configure the private scanner endpoint, production email delivery, retention and deletion policies, and legal terms before accepting public submissions at scale.
