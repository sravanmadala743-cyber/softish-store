# Security and distribution boundaries

- The browser contains only the Supabase URL and publishable key. Service-role credentials are never compiled into Vite assets.
- Every public-schema table has RLS. Publisher submissions and wishlist records are scoped to `auth.uid()`. Only active approved product metadata is readable through the catalogue policy.
- Submission files use a private quarantine bucket. Owners can upload into only their own submission namespace; object names use a fresh UUID and Storage `UPDATE` is not granted, preventing overwrite. Owners and authorized moderators can inspect private objects; anonymous reads are not permitted.
- Optional publisher media includes one banner (8 MiB maximum), one icon (2 MiB maximum), and up to eight screenshots (8 MiB each), all signature-checked PNG, JPEG, or WebP. Artwork and installers remain private until server-side file and product validation completes. The publishing database function promotes artwork and listing metadata together; administrators cannot approve their own submissions. No browser write policy exists for the public-read artwork bucket.
- Edge Functions verify the user JWT, resolve the user with Supabase Auth, and use the server-side service role only after checking ownership or administrator membership.
- The server validates supported suffixes and recognized file signatures, enforces 50 MiB per-file and 200 MiB per-submission limits, calculates SHA-256, then rechecks file bytes and hashes before publication. The browser-supplied MIME type is not trusted; the registered type is derived server-side.
- Softish does not run malware or antivirus scans on publisher uploads. File format, signature, size and hash checks do not establish that a file is safe to install. This limitation is disclosed in the publisher flow and on Softish-hosted product pages. Customers should install only software from publishers they trust and use their own security tools.
- Newly submitted distribution files remain in private quarantine and can only be delivered through an authorized, short-lived download flow. An approved listing is not a malware-free certification.
- Admin role assignment is an out-of-band database operation. Admin moderation is protected by both an Edge Function role check and database-side role validation; users cannot approve themselves.
- Moderation actions create audit records. Owners can read only their own private submissions and cannot mutate review states.

## Not yet provided

Softish does not process payments or create paid purchase entitlements. Paid listings link to publisher-managed Gumroad product pages; Gumroad owns checkout, payment confirmation and delivery. Softish receives no Gumroad webhook or sale record and cannot verify what Gumroad delivered. Configure production email delivery, retention and deletion policies, and legal terms before accepting public submissions at scale.
