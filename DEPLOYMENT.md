# GitHub Pages deployment

The storefront is a Vite static site. GitHub Actions builds the React app and publishes `dist/`. The built assets use relative paths; runtime routing supports both the legacy `https://sravanmadala743-cyber.github.io/softish-store/` URL and the new canonical domain `https://softish.store/`. The workflow copies `index.html` to `404.html` so direct route refreshes load the SPA.

## Repository setup

1. Create or use the repository `<USERNAME>/softish-store` under the confirmed GitHub account.
2. Push the project to the `main` branch.
3. In **Settings → Pages**, select **GitHub Actions** as the build and deployment source if it is not already selected.
4. In **Settings → Secrets and variables → Actions → Variables**, add:
   - `VITE_SUPABASE_URL` — the Supabase project URL.
   - `VITE_SUPABASE_PUBLISHABLE_KEY` — the Supabase publishable key. This key is designed for browser use; never add a service-role key here.
   - `VITE_SUPABASE_STORAGE_TUS_URL` — optional override for a self-hosted or custom Storage endpoint.
5. Push to `main` or run **Build and deploy Softish Store** from the Actions tab.

The production address is `https://softish.store/` after the repository Pages domain and registrar DNS are configured. Until then, the legacy Pages URL remains supported.

## Custom domain cutover

The source and build are prepared for `softish.store`, but GitHub Pages and registrar DNS still need to be connected. This repository publishes with a custom GitHub Actions workflow, so set the custom domain in **Repository → Settings → Pages**; a `CNAME` file does not configure a custom Actions deployment.

1. In GitHub profile **Settings → Pages**, add `softish.store` as a verified domain and copy the TXT challenge GitHub provides.
2. At the domain registrar, add that TXT record. Keep it after verification to prevent another GitHub account from claiming the domain.
3. In the repository's **Settings → Pages**, set custom domain to `softish.store`.
4. At the registrar, point the apex (`@`) to GitHub Pages with these A records: `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, and `185.199.111.153`. Add the GitHub Pages AAAA records if the registrar supports IPv6: `2606:50c0:8000::153`, `2606:50c0:8001::153`, `2606:50c0:8002::153`, and `2606:50c0:8003::153`.
5. Optionally create `www` as a CNAME to `sravanmadala743-cyber.github.io` (without `/softish-store`). Remove conflicting parking/default A or AAAA records.
6. Wait for DNS and GitHub's HTTPS certificate, then enable **Enforce HTTPS** in **Settings → Pages**.

GitHub recommends verifying domain ownership before attaching the domain to the repository. DNS changes can take time to propagate. Do not remove the legacy Pages URL from Supabase's redirect allow list until the new domain sign-in flow has been checked.

## Local build

Copy `.env.example` to `.env.local` and fill in the Supabase project URL and publishable key. Then run:

```sh
npm ci
npm run typecheck
npm run lint
npm run build
npm run dev
```

For a local production preview, use `npm run preview`. To check the repository-prefix build locally, set `GITHUB_ACTIONS=true` before `npm run build`, then serve the generated `dist` directory beneath `/softish-store/`.

The workflow uses repository variables because the Supabase URL and publishable key are public browser configuration. Supabase service-role credentials belong only to Supabase-managed Edge Function secrets and must never be committed or passed to Vite.
