# Supabase setup and authentication

The frontend uses one Supabase project for Auth, Postgres, Storage, and Edge Functions. The connected project URL is `https://nxkbvlifcveobynwviin.supabase.co` (project ref `nxkbvlifcveobynwviin`). The browser uses the project's publishable key only.

Live configuration checked on 2026-12-09: email/password signup is enabled and email confirmation is required. Google and GitHub OAuth are enabled; Azure (Microsoft) is disabled and is not offered by the app. The app checks public Auth provider settings before starting OAuth. The database migration and scanning Edge Functions are deployed. The external ClamAV service is not configured yet, so submission uploads remain fail-closed until its URL and token are added as Supabase Function Secrets.

## Database and private storage

The marketplace migrations are in `supabase/migrations/`. They create `profiles`, `publisher_profiles`, `admin_roles`, `product_submissions`, `submission_files`, `products`, `wishlist`, and `moderation_logs`, enable RLS on each public table, create the private `submission-quarantine` bucket, and define private object policies. `submission_files.file_kind` distinguishes distribution files, banners, product icons and screenshots.

Distribution files stay in the private bucket with a 50 MiB per-object and 200 MiB per-submission limit. Optional images accept PNG, JPEG or WebP: one banner (8 MiB maximum), one product icon (2 MiB maximum), and up to eight screenshots (8 MiB each); they count toward the submission total. The Edge Function verifies file signatures and calculates SHA-256; the browser MIME type is not trusted. All files remain private until ClamAV returns a clean verdict. The database then publishes listing metadata and promotes artwork automatically. Manual approval actions are disabled. Installer binaries remain in private quarantine and are not downloadable from Softish.

The `private` schema is deliberately not exposed through the Data API. Its `is_softish_admin()` helper is called from RLS policies. Moderation and automatic publication RPCs run as `SECURITY INVOKER` and are executable only by `service_role`; the administrator Edge Function checks the authenticated database role and accepts rejection, suspension, or removal only. Ordinary users cannot write admin roles, moderation logs, product rows, scan results, or submission statuses.

Configure the external ClamAV container and the required Supabase secrets by following [scanner/README.md](./scanner/README.md). Until the HTTPS scanner endpoint and token pass the readiness check, uploads fail closed and submissions cannot auto-publish.

## Browser environment

Copy `.env.example` to `.env.local` and set:

```dotenv
VITE_SUPABASE_URL=https://nxkbvlifcveobynwviin.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

The value beginning `sb_publishable_` is public client configuration. Do not put a secret or service-role key in any `VITE_` variable. GitHub Pages uses repository variables with the same names.

## Deploy Edge Functions

Function sources are in `supabase/functions/`. With a Supabase CLI session linked to this project, deploy each function with JWT verification enabled:

```sh
supabase functions deploy begin-submission-upload --project-ref nxkbvlifcveobynwviin
supabase functions deploy register-submission-file --project-ref nxkbvlifcveobynwviin
supabase functions deploy submit-submission --project-ref nxkbvlifcveobynwviin
supabase functions deploy scan-submission-file --project-ref nxkbvlifcveobynwviin
supabase functions deploy withdraw-submission --project-ref nxkbvlifcveobynwviin
supabase functions deploy moderate-submission --project-ref nxkbvlifcveobynwviin
```

Keep `verify_jwt = true`. Supabase provides `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` to functions; the service-role key must remain server-side. If redeploying manually, deploy the shared files under `_shared/` with the selected function.

## Email and OAuth providers

Email/password signup, login, verification callbacks, password reset and password update are implemented with Supabase Auth. Review the Auth email-confirmation setting, configure a production SMTP sender and verify that confirmation and reset email templates use the requested redirect URLs before release.

The custom-domain cutover is pending DNS and GitHub Pages verification. The source configuration now targets these Supabase Auth URLs, but the hosted Supabase dashboard has not been updated because the connected Supabase tools do not expose Auth URL configuration. In **Authentication → URL Configuration**, set:

- **Site URL:** `https://softish.store/`
- Add these URLs to the redirect allow list. Keep the legacy entries until sign-in on the new domain has been verified:

- `https://softish.store/auth/callback`
- `https://softish.store/auth/reset`
- `https://sravanmadala743-cyber.github.io/softish-store/auth/callback` (temporary transition)
- `https://sravanmadala743-cyber.github.io/softish-store/auth/reset` (temporary transition)
- `http://localhost:5173/auth/callback`
- `http://localhost:5173/auth/reset`

Configure the Google and GitHub provider callbacks as the Supabase callback URL shown on the provider settings page (normally `https://nxkbvlifcveobynwviin.supabase.co/auth/v1/callback`). The app callback above is the post-auth redirect URL and must be allow-listed separately.

- **Google:** in Google Cloud, add `https://softish.store` under **Authorized JavaScript origins** (keep `http://localhost:5173` for development). The authorized redirect URI remains the Supabase callback URL; the domain change does not change it. The app callback URL above is Supabase's post-login destination.
- **GitHub:** in GitHub Developer Settings, update the OAuth App's **Homepage URL** to `https://softish.store`. Its authorization callback remains the Supabase callback URL.

The Auth callback URL configuration can also be applied with `supabase config push` from an authenticated Supabase CLI session; the required target values are in `supabase/config.toml`. The CLI session on the development workspace is not authenticated, so the dashboard is the available manual route here.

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
