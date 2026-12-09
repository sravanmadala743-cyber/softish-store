# Softish Store

Softish Store is an authenticated React and TypeScript marketplace for PC games and software. The storefront starts with a clean catalogue: only products approved in Supabase are visible. Publisher submissions and their binaries remain private until moderator review.

The client uses Vite, React Router, Supabase Auth, Postgres Row Level Security, private Supabase Storage and resumable TUS uploads. There are no seeded/sample product records, mock checkout flows, public download URLs or fictional partner claims.

## Run locally

```sh
npm ci
Copy-Item .env.example .env.local
# Fill in VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.local
npm run dev
```

Vite normally serves the app at `http://localhost:5173/`. Supabase setup, redirects and provider requirements are in [SUPABASE_SETUP.md](./SUPABASE_SETUP.md). Build and Pages instructions are in [DEPLOYMENT.md](./DEPLOYMENT.md).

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
- `.github/workflows/deploy.yml` — typecheck, lint, production build, SPA route fallback and GitHub Pages deployment.

## Product and distribution status

Publishers can submit product information and `.exe`, `.msi`, `.zip`, `.7z`, `.rar` or `.msix` files. Each object is capped at 50 MiB and a submission is capped at 200 MiB. Supabase Edge Functions validate file signatures, compute SHA-256 and persist metadata. Upload progress and server validation status are shown in the form.

New files remain in a private quarantine bucket. Publishers may add one optional PNG, JPEG or WebP banner (up to 8 MiB), one product icon (up to 2 MiB), and up to eight screenshots (up to 8 MiB each). Images remain private during review and are promoted to the public artwork bucket only after moderator approval. This project has no malware scanner or customer download service, so uploaded executables remain unavailable for download and are marked unverified. No price, rating, download count or publisher relationship is invented.

## Live services and remaining setup

The connected Supabase project has email signup enabled with email confirmation required. Google and GitHub OAuth are enabled and checked by the sign-in screen; Microsoft/Azure is disabled and is not offered. Supabase Auth still needs a production Site URL and exact redirect allow-list entries before OAuth can return to GitHub Pages. Production SMTP and a database-assigned administrator account also need owner configuration. GitHub Pages uses the two public Supabase repository variables and the production workflow.

No payment, purchase entitlement, customer installer delivery, desktop launcher, public support address or finalized legal policy is provided. See [SECURITY.md](./SECURITY.md) for the limits of file and moderation safety.
