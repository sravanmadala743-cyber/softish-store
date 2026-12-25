# Softish Store

Softish Store is an authenticated React and TypeScript marketplace for PC games and software. The storefront starts with a clean catalogue: only active products approved in Supabase are visible. Publisher submissions remain private until server-side file and product validation completes.

The client uses Vite, React Router, Supabase Auth, PostgreSQL Row Level Security, private Supabase Storage for artwork/legacy installers, and private Backblaze B2 multipart storage for new distribution binaries. There are no seeded/sample product records, public download URLs or fictional partner claims.

## Run locally

```sh
npm ci
Copy-Item .env.example .env.local
# Fill in VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.local
npm run dev
```

The production domain is `https://softish.store/` on Cloudflare Pages; the legacy GitHub Pages URL remains available while the migration is verified. Vite normally serves the app at `http://localhost:5173/`. Supabase setup, redirects and provider requirements are in [SUPABASE_SETUP.md](./SUPABASE_SETUP.md). Backblaze B2 setup, rollout, tests and rollback are in [B2_STORAGE_SETUP.md](./B2_STORAGE_SETUP.md). Cloudflare Pages and legacy GitHub Pages build instructions are in [DEPLOYMENT.md](./DEPLOYMENT.md). AdSense account, consent and setup requirements are in [ADS_SETUP.md](./ADS_SETUP.md). Publisher release channels and Butler/Wharf patch workflows are in [RELEASE_CHANNELS.md](./RELEASE_CHANNELS.md).

## Checks

```sh
npm run typecheck
npm run lint
npm run build
npm run preview
```

## Project structure

- `src/pages/` — authenticated storefront, empty catalogue, product views, publisher submission/dashboard/release management, administrator moderation and account screens.
- `src/components/` — Softish header/footer, product cards and original CSS artwork.
- `src/data/products.ts` — product model and category options; no sample data is seeded here.
- `src/state/` — Supabase Auth state, approved products and account-backed wishlist state.
- `src/lib/supabase.ts` — public browser client configuration.
- `src/index.css` — the existing editorial design system plus authentication and publisher workspace styles.
- `supabase/migrations/` — marketplace schema, constraints, indexes, RLS, private storage policies and moderation transactions.
- `supabase/functions/` — authenticated Supabase uploads, direct-to-B2 multipart orchestration, entitlement-checked release downloads, release publishing, submission withdrawal and moderator endpoints.
- `supabase/functions/adsense-report/` — administrator-only, read-only AdSense reporting proxy; Google OAuth credentials remain in Supabase function secrets.
- `src/pages/WhyAdsPage.tsx` and `src/pages/WhoIsSoftyPage.tsx` — public mascot-led information pages; Softy's story is discovered through store search.
- `src/lib/advertising.ts` and `src/components/AdSlot.tsx` — approval-gated, lazy AdSense placements limited to the storefront, catalog and product routes.
- `public/404.html` — GitHub Pages fallback; Cloudflare Pages builds omit it so unmatched app routes fall through to `index.html`.
- `supabase/functions/cashfree-*` — retired Cashfree payment entry points kept as disabled compatibility routes; historical records remain preserved.
- `src/lib/externalCheckout.ts` — strict HTTPS Gumroad product URL validation for seller-managed external checkout links.
- `supabase/migrations/20261213190100_enable_external_gumroad_checkout.sql` — seller product-link fields and database constraints; does not create payment orders or entitlements.
- `supabase/migrations/20261213120000_cashfree_marketplace_payments.sql` — price snapshots, orders, events, entitlements, refund ledger and RLS.
- `supabase/migrations/20261213153000_cashfree_refund_workflow.sql` — idempotent full-order refund request workflow.
- `B2_STORAGE_SETUP.md` — Backblaze bucket/token setup, Edge secrets, CORS, rollout, tests and rollback.
- `PAYMENT_SETUP.md` — external Gumroad checkout setup and its delivery, fee and purchase-history limits.
- `PAYMENTS_RESEARCH.md` — official provider findings, the selected link-out approach and historical Cashfree review.
- `.github/workflows/deploy.yml` — retained GitHub Pages compatibility deployment; Cloudflare Pages builds from `main` separately.

## Product and distribution status

Publishers can submit product information and `.exe`, `.msi`, `.zip`, `.7z`, `.rar` or `.msix` files. Once B2 is configured and deployed, multipart uploads default to 5 GiB per file and 20 GiB per submission; both are configurable server-side. Uploads go directly from the browser to private B2 through short-lived signed part URLs. A 50 MiB per-file / 200 MiB per-submission Supabase fallback remains only while B2 is not configured. Existing binaries keep working from Supabase Storage, and images continue using Supabase.

New B2 binaries remain private and are validated server-side using file signatures, size, ownership, content metadata and a stable ETag; Supabase-backed legacy files and images retain SHA-256 validation. New distribution files stay private until a temporary GitHub Actions runner reports a signed clean ClamAV scan and server checks pass. Actions checks the queue every five minutes, but may start later; large files take longer. GitHub processes the bytes on an ephemeral runner, and the workflow does not retain them as artifacts. If scan configuration or processing fails, the file remains private. A clean verdict only reduces known-threat risk; it is not a safety guarantee. Older approved listings may predate screening. Setup and deployment are in [SCANNING_SETUP.md](./SCANNING_SETUP.md). Artwork remains in Supabase Storage: one optional PNG, JPEG or WebP banner (up to 8 MiB), one product icon (up to 2 MiB), and up to eight screenshots (8 MiB each). Free downloads use Softish's authorized temporary-download flow. Paid products link to the publisher's Gumroad page; paid files uploaded to Softish remain private and the publisher must also upload the customer release to Gumroad. Softish cannot verify the copy Gumroad serves or a completed Gumroad purchase. No price, rating, download count or publisher relationship is invented.

## Live services and remaining setup

Supabase authentication and the database remain the account and metadata services. B2 binaries, Gumroad external checkout and the static frontend remain separate. The private ClamAV scan queue, Supabase migration and Edge Functions are deployed; the GitHub Actions workflow is active and uses free hosted runners. A real upload-to-verdict scan has not yet been verified, so files remain private until the signed scan result and server checks succeed. Scans may be delayed, and a clean result is not a safety guarantee. See [SCANNING_SETUP.md](./SCANNING_SETUP.md) for owner verification steps.

Advertising remains disabled until an AdSense publisher account and site are approved, ad units are configured, and Google Privacy & messaging consent messages are live. The deployment workflow can publish `ads.txt` from the public publisher ID. AdSense reporting credentials are separate Supabase Edge Function secrets; see [ADS_SETUP.md](./ADS_SETUP.md). No advertising impressions or revenue are fabricated.

Paid catalogue listings can use a seller-provided Gumroad product URL. Gumroad hosts checkout and delivery, may show UPI to Indian buyers depending on the transaction, and pays sellers under its own account, fee and payout rules. Softish does not receive payment notifications, verify Gumroad sales, create paid entitlements, import Gumroad purchase history or deliver the paid file. This is an external-link checkout, not an integrated payment processor. No Gumroad product purchase has been test-purchased in this environment. The legacy Cashfree Easy Split implementation remains retired; its historical payment tables and records are preserved. See [PAYMENT_SETUP.md](./PAYMENT_SETUP.md), [PAYMENTS_RESEARCH.md](./PAYMENTS_RESEARCH.md) and [SECURITY.md](./SECURITY.md) for the current boundaries.
