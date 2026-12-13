# Softish Store

Softish Store is an authenticated React and TypeScript marketplace for PC games and software. The storefront starts with a clean catalogue: only active products approved in Supabase are visible. Publisher submissions remain private until automated file scans and validation checks pass.

The client uses Vite, React Router, Supabase Auth, Postgres Row Level Security, private Supabase Storage and resumable TUS uploads. There are no seeded/sample product records, public download URLs or fictional partner claims.

## Run locally

```sh
npm ci
Copy-Item .env.example .env.local
# Fill in VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.local
npm run dev
```

The production domain is `https://softish.store/`; the legacy GitHub Pages URL remains supported during DNS cutover. Vite normally serves the app at `http://localhost:5173/`. Supabase setup, redirects and provider requirements are in [SUPABASE_SETUP.md](./SUPABASE_SETUP.md). Build and Pages instructions are in [DEPLOYMENT.md](./DEPLOYMENT.md).

## Checks

```sh
npm run typecheck
npm run lint
npm run build
npm run preview
```

## Project structure

- `src/pages/` — authenticated storefront, empty catalogue, product views, publisher submission/dashboard, administrator moderation and account screens.
- `src/components/` — Softish header/footer, product cards and original CSS artwork.
- `src/data/products.ts` — product model and category options; no sample data is seeded here.
- `src/state/` — Supabase Auth state, approved products and account-backed wishlist state.
- `src/lib/supabase.ts` — public browser client configuration.
- `src/index.css` — the existing editorial design system plus authentication and publisher workspace styles.
- `supabase/migrations/` — marketplace schema, constraints, indexes, RLS, private storage bucket/policies and moderation transaction.
- `supabase/functions/` — authenticated upload, registration, submission, withdrawal and moderator endpoints.
- `supabase/functions/cashfree-*` — retired Cashfree Easy Split entry points; payment operations remain disabled pending an approved seller-owned OAuth partner integration.
- `supabase/migrations/20261213120000_cashfree_marketplace_payments.sql` — price snapshots, orders, events, entitlements, refund ledger and RLS.
- `supabase/migrations/20261213153000_cashfree_refund_workflow.sql` — idempotent full-order refund request workflow.
- `PAYMENT_SETUP.md` — seller setup tutorial, Cashfree OAuth compatibility boundary, and approval/sandbox requirements.
- `PAYMENTS_RESEARCH.md` — current official Cashfree OAuth, Partner Terms and eligibility review.
- `.github/workflows/deploy.yml` — typecheck, lint, production build, SPA route fallback and GitHub Pages deployment.

## Product and distribution status

Publishers can submit product information and `.exe`, `.msi`, `.zip`, `.7z`, `.rar` or `.msix` files. Each object is capped at 50 MiB and a submission is capped at 200 MiB. Supabase Edge Functions validate file signatures, compute SHA-256 and persist metadata. Upload progress and server validation status are shown in the form.

New files remain in a private quarantine bucket. Publishers may add one optional PNG, JPEG or WebP banner (up to 8 MiB), one product icon (up to 2 MiB), and up to eight screenshots (up to 8 MiB each). The ClamAV integration screens binaries and images before the database can automatically approve a listing; artwork is promoted only after every file receives a clean verdict. Installers remain private and no customer download service is provided. The scanner code is in `scanner/`, but its secure HTTPS endpoint and shared secret still need to be configured before uploads can start. No price, rating, download count or publisher relationship is invented.

## Live services and remaining setup

The connected Supabase project has email signup enabled with email confirmation required. Google and GitHub OAuth are enabled and checked by the sign-in screen; Microsoft/Azure is disabled and is not offered. Supabase Auth production URLs are configured for GitHub Pages. Production SMTP and a database-assigned administrator account also need owner configuration. GitHub Pages uses the two public Supabase repository variables and the production workflow. See [ClamAV setup](./scanner/README.md) before enabling publisher uploads.

Cashfree documents a Partner Platform OAuth path that may support seller-authorized accounts, without sellers sharing their merchant API keys. Softish is not registered or approved as a Cashfree software partner and has no partner OAuth credentials or configured webhook. Cashfree also publishes a Qualified Referral restriction for already-onboarded merchants that must be reconciled with its OAuth guide. Its Partner Terms require Cashfree Information to stay on India-based servers unless Cashfree approves otherwise in writing; the connected Supabase project is in Tokyo (`ap-northeast-1`), so paid checkout and paid listings remain disabled until Cashfree approves the data path or payment processing is isolated in India. No sandbox transaction or payment entitlement flow is claimed as tested. The legacy Easy Split implementation has been retired without deleting historical payment records. See [PAYMENT_SETUP.md](./PAYMENT_SETUP.md) and [PAYMENTS_RESEARCH.md](./PAYMENTS_RESEARCH.md) for the compatibility findings and required Cashfree approvals. See [SECURITY.md](./SECURITY.md) for file and moderation safety limitations.
