# Supabase setup and authentication

The frontend uses one Supabase project for Auth, Postgres, Storage, and Edge Functions. The connected project URL is `https://nxkbvlifcveobynwviin.supabase.co` (project ref `nxkbvlifcveobynwviin`). The browser uses the project's publishable key only.

Live configuration was last checked on 2026-12-09: email/password signup is enabled and email confirmation is required. Google and GitHub OAuth are enabled; Azure (Microsoft) is disabled and is not offered by the app. The app checks public Auth provider settings before starting OAuth. Private ClamAV integration source is in the repository; it is not active in production until paired GitHub/Supabase scan secrets, the migration and functions are configured and deployed. See [SCANNING_SETUP.md](./SCANNING_SETUP.md).

## Database and private storage

The marketplace migrations are in `supabase/migrations/`. They create `profiles`, `publisher_profiles`, `admin_roles`, `product_submissions`, `submission_files`, `products`, `wishlist`, and `moderation_logs`, enable RLS on each public table, create the private `submission-quarantine` bucket, and define private object policies. `submission_files.file_kind` distinguishes distribution files, banners, product icons and screenshots. The additive Backblaze B2 migration is documented in [B2_STORAGE_SETUP.md](./B2_STORAGE_SETUP.md).

Existing distribution files remain in the private Supabase bucket and continue working under their original 50 MiB / 200 MiB limits. New distribution files upload directly to a private B2 bucket using resumable multipart uploads (5 GiB per file and 20 GiB per submission by default). Optional images accept PNG, JPEG or WebP: one banner (8 MiB maximum), one product icon (2 MiB maximum), and up to eight screenshots (8 MiB each); they stay in Supabase Storage. B2 checks signatures, sizes, storage metadata and ownership on the server; Supabase files retain SHA-256 checks. Once the scan workflow is configured, binaries are streamed from private storage through a temporary GitHub Actions runner. Publishing requires a signed clean verdict and a matching SHA-256 hash. GitHub Actions runs are queued and can be delayed; a clean result is not a safety guarantee, and historical listings may predate screening. Installer binaries remain private and are delivered only through the authorized download function.

The `private` schema is deliberately not exposed through the Data API. Its `is_softish_admin()` helper is called from RLS policies. Automatic publication RPCs run as `SECURITY INVOKER` and are executable only by `service_role`; the administrator Edge Function checks the authenticated database role and accepts rejection, suspension, or removal only. Ordinary users cannot write admin roles, moderation logs, product rows, file validation states, or submission statuses.

File validation checks supported extensions, content signatures, file size, SHA-256, ownership and required product metadata. ClamAV screening does not detect every threat and is not a safety certificate. Before the scanning migration is deployed, new rows stay at `not_configured` / `unverified` and the deployed site keeps its previous behavior. After deployment, distribution and release files must be pending then clean; artwork remains `not_configured` / `unverified` and goes through its existing image validation. Publisher releases are saved in a private queue until every full package and optional Butler patch pair passes screening.

## Browser environment

Copy `.env.example` to `.env.local` and set:

```dotenv
VITE_SUPABASE_URL=https://nxkbvlifcveobynwviin.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

The value beginning `sb_publishable_` is public client configuration. Do not put a secret or service-role key in any `VITE_` variable. GitHub Pages uses repository variables with the same names.

## Deploy Edge Functions

See [SCANNING_SETUP.md](./SCANNING_SETUP.md) before deploying scan functions. The result callback is intentionally public at the HTTP/JWT layer because the GitHub runner has no Supabase user JWT; it verifies an HMAC signature and a five-minute timestamp window before it can write any result. The queue worker endpoint also disables gateway JWT verification but requires a separate 256-bit worker secret. All publisher-facing scan and status functions retain JWT verification.

Function sources are in `supabase/functions/`. With a Supabase CLI session linked to this project, deploy each function with JWT verification enabled:

```sh
supabase functions deploy begin-submission-upload --project-ref nxkbvlifcveobynwviin
supabase functions deploy register-submission-file --project-ref nxkbvlifcveobynwviin
supabase functions deploy submit-submission --project-ref nxkbvlifcveobynwviin
supabase functions deploy scan-submission-file --project-ref nxkbvlifcveobynwviin
supabase functions deploy withdraw-submission --project-ref nxkbvlifcveobynwviin
supabase functions deploy moderate-submission --project-ref nxkbvlifcveobynwviin
```

After applying `supabase/migrations/20261224094633_backblaze_b2_storage.sql` and setting the B2 secrets, also deploy:

```sh
supabase functions deploy b2-submission-upload --project-ref nxkbvlifcveobynwviin
supabase functions deploy register-submission-file --project-ref nxkbvlifcveobynwviin
supabase functions deploy download-purchased-product --project-ref nxkbvlifcveobynwviin
supabase functions deploy submit-submission --project-ref nxkbvlifcveobynwviin
```

Keep `verify_jwt = true`. The old `scan-submission-file` route is a disabled compatibility endpoint that returns `410 Gone`; the publisher UI no longer calls it. Supabase provides `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` to functions; the service-role key must remain server-side. If redeploying manually, deploy the shared files under `_shared/` with the selected function.

## Email and OAuth providers

Email/password signup, login, verification callbacks, password reset and password update are implemented with Supabase Auth. Review the Auth email-confirmation setting, configure a production SMTP sender and verify that confirmation and reset email templates use the requested redirect URLs before release.

The production app constructs callback URLs from the current site origin. Confirm the hosted allow list in **Authentication → URL Configuration → Redirect URLs**; the checked-in `supabase/config.toml` is a source template and does not update hosted Auth settings on its own.

- **Site URL:** `https://softish.store/`
- Add these URLs to the redirect allow list. Keep the legacy entries during the transition, then remove them after legacy-link sign-in is no longer needed:

- `https://softish.store/auth/callback`
- `https://softish.store/auth/reset`
- `https://www.softish.store/auth/callback`
- `https://www.softish.store/auth/reset`
- `https://softish-store.pages.dev/auth/callback`
- `https://softish-store.pages.dev/auth/reset`
- `https://sravanmadala743-cyber.github.io/softish-store/auth/callback` (temporary transition)
- `https://sravanmadala743-cyber.github.io/softish-store/auth/reset` (temporary transition)
- `http://localhost:5173/auth/callback`
- `http://localhost:5173/auth/reset`

Configure the Google and GitHub provider callbacks as the Supabase callback URL shown on the provider settings page (normally `https://nxkbvlifcveobynwviin.supabase.co/auth/v1/callback`). The app callback above is the post-auth redirect URL and must be allow-listed separately.

- **Google:** in Google Cloud, add `https://softish.store` under **Authorized JavaScript origins** (keep `http://localhost:5173` for development). The authorized redirect URI remains the Supabase callback URL; the domain change does not change it. The app callback URL above is Supabase's post-login destination.
- **GitHub:** in GitHub Developer Settings, update the OAuth App's **Homepage URL** to `https://softish.store`. Its authorization callback remains the Supabase callback URL.

The Auth URL values are also recorded in `supabase/config.toml` for future configuration pushes.

The app shows a provider-specific configuration error if Google or GitHub is disabled. Do not place provider secrets in the frontend or repository.

## Administrator bootstrap

An administrator role is stored in `admin_roles`; it cannot be assigned through the app. After the owner account exists and is email-verified, run this from the Supabase SQL editor, replacing the email with the exact owner account email:

```sql
insert into public.admin_roles(user_id, role)
select id, 'admin'
from auth.users
where lower(email) = lower('owner@example.com')
on conflict (user_id) do update set role = excluded.role;
```

Keep membership small. Review access and remove the role when it is no longer needed. The application never reads the service-role key.
