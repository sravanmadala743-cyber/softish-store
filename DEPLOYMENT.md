# Production deployment

The production storefront is hosted on Cloudflare Pages at `https://softish.store/`. Cloudflare serves the static React/Vite frontend and provides its CDN. Supabase remains responsible for authentication, Postgres, RLS, Storage and Edge Functions. Backblaze B2 remains private binary storage, and paid product links continue to use Gumroad.

## Cloudflare Pages settings

The connected Pages project is `softish-store`, built from the `main` branch of `sravanmadala743-cyber/softish-store`.

- Framework preset: Vite
- Build command: `npm run build`
- Build output directory: `dist`
- Production domain: `https://softish.store`
- Default Pages domain: `https://softish-store.pages.dev`

In **Workers & Pages → softish-store → Settings → Variables and Secrets**, add these public build settings to the **Production** environment:

- `VITE_SUPABASE_URL` — the Supabase project URL.
- `VITE_SUPABASE_PUBLISHABLE_KEY` — the browser-safe publishable key. Never put a service-role key in a `VITE_` variable.
- `VITE_SUPABASE_STORAGE_TUS_URL` — optional custom Storage endpoint.
- The `VITE_ADSENSE_*` values from [ADS_SETUP.md](./ADS_SETUP.md), only after AdSense approval and consent setup.

Vite embeds these values when it builds the site. After adding or changing a variable, run a new production deployment; editing the dashboard alone does not update the already-built files. The sign-in page names any required variable that is missing from a build.

The Vite build removes the root `404.html` only when Cloudflare Pages is building. That lets Pages serve `index.html` for routes such as `/auth`, `/auth/callback`, `/auth/reset`, `/product/example`, and `/publisher`, so React Router can handle direct visits and refreshes. Non-Cloudflare builds retain `public/404.html` for the legacy GitHub Pages fallback; `src/main.tsx` restores the requested route before React Router starts.

## Supabase Auth redirects

Keep the Supabase Site URL set to `https://softish.store`. The app builds post-auth redirects from the current origin in `src/state/AuthProvider.tsx`; allow these exact paths in **Authentication → URL Configuration → Redirect URLs**:

```text
https://softish.store/auth/callback
https://softish.store/auth/reset
https://www.softish.store/auth/callback
https://www.softish.store/auth/reset
https://softish-store.pages.dev/auth/callback
https://softish-store.pages.dev/auth/reset
http://localhost:5173/auth/callback
http://localhost:5173/auth/reset
```

The `www` and Pages host entries are only needed if those hosts will be used. Keep the legacy GitHub Pages callback entries until sign-in from that address is no longer needed. Google and GitHub's provider callback URI remains the Supabase project's `/auth/v1/callback`; these app URLs are the redirects after Supabase completes OAuth.

## Backblaze B2 CORS

Production uploads originate from `https://softish.store`, which is already included in the bucket's documented CORS policy. Add `https://softish-store.pages.dev` if testing uploads on the temporary Pages hostname. See [B2_STORAGE_SETUP.md](./B2_STORAGE_SETUP.md) for the exact CORS JSON and safe CLI command. B2 credentials remain Supabase Edge Function secrets; they are not Cloudflare build variables.

## GitHub Pages compatibility

The existing `.github/workflows/deploy.yml`, `public/404.html`, and legacy `github.io/softish-store` path are retained while Cloudflare production routes and authentication are verified. The GitHub Actions workflow still publishes its own compatibility build; it is not the production hosting configuration. Retire it only after the Cloudflare domain, direct-route refresh, email callbacks and OAuth callbacks have been checked.

## Local build

Copy `.env.example` to `.env.local` and fill in the Supabase URL and publishable key, then run:

```sh
npm ci
npm run typecheck
npm run lint
npm run build
npm run dev
```

Vite normally serves the local app at `http://localhost:5173/`. To simulate Cloudflare's SPA output locally in PowerShell:

```powershell
$env:CF_PAGES = "1"
npm run build
Remove-Item Env:CF_PAGES
```

That build should not contain a root `dist/404.html`. A normal build retains it for the legacy GitHub Pages fallback. Use `npm run preview` to inspect a production build locally.

The Supabase URL and publishable key are public browser configuration. Supabase service-role credentials and B2 application keys belong only in their provider-managed server-side secret stores. AdSense remains off until the site is approved and Google consent messages are live; the GitHub workflow writes `ads.txt` only when given a valid public publisher ID.
