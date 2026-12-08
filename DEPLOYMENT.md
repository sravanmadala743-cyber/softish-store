# GitHub Pages deployment

The storefront is a Vite static site. GitHub Actions builds the React app and publishes `dist/` with the GitHub Pages artifact and deployment actions. The build sets Vite's base to `/softish-store/`, React Router uses that base as its basename, and the workflow copies `index.html` to `404.html` so direct route refreshes load the SPA.

## Repository setup

1. Create or use the repository `<USERNAME>/softish-store` under the confirmed GitHub account.
2. Push the project to the `main` branch.
3. In **Settings → Pages**, select **GitHub Actions** as the build and deployment source if it is not already selected.
4. In **Settings → Secrets and variables → Actions → Variables**, add:
   - `VITE_SUPABASE_URL` — the Supabase project URL.
   - `VITE_SUPABASE_PUBLISHABLE_KEY` — the Supabase publishable key. This key is designed for browser use; never add a service-role key here.
   - `VITE_SUPABASE_STORAGE_TUS_URL` — optional override for a self-hosted or custom Storage endpoint.
5. Push to `main` or run **Build and deploy Softish Store** from the Actions tab.

Once the first Pages deployment succeeds, the expected address is `https://<USERNAME>.github.io/softish-store/`. Verify the URL and a deep route such as `/softish-store/games` after deployment; the workflow alone does not prove that Pages is live.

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
