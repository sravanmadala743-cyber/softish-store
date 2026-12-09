# Security and distribution boundaries

- The browser contains only the Supabase URL and publishable key. Service-role credentials are never compiled into Vite assets.
- Every public-schema table has RLS. Publisher submissions and wishlist records are scoped to `auth.uid()`. Only active approved product metadata is readable through the catalogue policy.
- Submission files use a private quarantine bucket. Owners can upload into only their own submission namespace; object names use a fresh UUID and Storage `UPDATE` is not granted, preventing overwrite. Owners and authorized moderators can inspect private objects; anonymous reads are not permitted.
- Optional publisher media includes one banner (8 MiB maximum), one icon (2 MiB maximum), and up to eight screenshots (8 MiB each), all signature-checked PNG, JPEG, or WebP. Images remain in private quarantine and are visible to moderators through short-lived signed previews. Only the admin approval path can copy validated artwork to the public-read `published-product-banners` bucket; no browser upload policy exists for that bucket. Suspending or removing a listing clears its media references and removes its public objects.
- Edge Functions verify the user JWT, resolve the user with Supabase Auth, and use the server-side service role only after checking ownership or administrator membership.
- The server validates supported suffixes and recognized file signatures, enforces 50 MiB per-file and 200 MiB per-submission limits, and calculates SHA-256. The browser-supplied MIME type is not trusted; the registered type is derived server-side.
- No malware scanner is integrated. Submitted files remain quarantined and are marked `not_configured` / unverified. There is no public URL or customer download handler.
- Admin role assignment is an out-of-band database operation. Admin moderation is protected by both an Edge Function role check and database-side role validation; users cannot approve themselves.
- Moderation actions create audit records. Owners can read only their own private submissions and cannot mutate review states.

## Not yet provided

This storefront does not offer payment, purchase entitlements, malware-free assurances, public installer downloads, a launcher, or a production support process. Configure OAuth credentials, production email delivery, retention and deletion policies, malware scanning, and legal terms before accepting public submissions at scale.
