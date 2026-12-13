# GitHub Pages deployment

The storefront is a Vite static site. GitHub Actions builds the React app and publishes `dist/`. The built assets use relative paths; runtime routing supports both the legacy `https://sravanmadala743-cyber.github.io/softish-store/` URL and the new canonical domain `https://softish.store/`. The custom `public/404.html` fallback redirects deep links into the app shell and restores the original path before React Router starts.

## Repository setup

1. Create or use the repository `<USERNAME>/softish-store` under the confirmed GitHub account.
2. Push the project to the `main` branch.
3. In **Settings → Pages**, select **GitHub Actions** as the build and deployment source if it is not already selected.
4. In **Settings → Secrets and variables → Actions → Variables**, add:
   - `VITE_SUPABASE_URL` — the Supabase project URL.
   - `VITE_SUPABASE_PUBLISHABLE_KEY` — the Supabase publishable key. This key is designed for browser use; never add a service-role key here.
   - `VITE_SUPABASE_STORAGE_TUS_URL` — optional override for a self-hosted or custom Storage endpoint.
   - The `VITE_ADSENSE_*` variables from [ADS_SETUP.md](./ADS_SETUP.md) only after AdSense approval and privacy messaging setup. These values are public publisher/unit IDs, never secrets.
5. Push to `main` or run **Build and deploy Softish Store** from the Actions tab.

The production address is `https://softish.store/`. The repository Pages setting now uses `softish.store`; GitHub reports the domain verified, HTTPS enforced, and its certificate approved. The legacy Pages URL remains supported by the runtime base-path detection.

## Custom domain status

The apex A records point to GitHub Pages and the domain is verified. The `www` DNS alias is present, but GitHub's current certificate covers only `softish.store`; use the apex URL until HTTPS for `www.softish.store` is available. This repository publishes with a custom GitHub Actions workflow, so the repository's Pages setting controls the domain; a `CNAME` file does not configure a custom Actions deployment.

GitHub recommends verifying domain ownership before attaching a future custom domain. Its apex DNS targets are `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, and `185.199.111.153`; optional IPv6 targets are `2606:50c0:8000::153`, `2606:50c0:8001::153`, `2606:50c0:8002::153`, and `2606:50c0:8003::153`. The optional `www` CNAME should point to `sravanmadala743-cyber.github.io` without the repository path.

## Local build

Copy `.env.example` to `.env.local` and fill in the Supabase project URL and publishable key. Then run:

```sh
npm ci
npm run typecheck
npm run lint
npm run build
npm run dev
```

For a local production preview, use `npm run preview`. Relative asset URLs and runtime base-path detection support both the custom domain root and the legacy `/softish-store/` project path.

The workflow uses repository variables because the Supabase URL and publishable key are public browser configuration. Supabase service-role credentials belong only to Supabase-managed Edge Function secrets and must never be committed or passed to Vite.

AdSense remains off by default. Do not set the consent-ready flag until the approved Google Privacy & messaging configuration is live. The deployment workflow writes `dist/ads.txt` only when a valid public publisher ID is supplied.
