# Supabase setup and authentication

The frontend uses one Supabase project for Auth, Postgres, Storage, and Edge Functions. The connected project URL is `https://nxkbvlifcveobynwviin.supabase.co` (project ref `nxkbvlifcveobynwviin`). The browser uses the project's publishable key only.

Live configuration checked on 2026-12-08: email/password signup is enabled and email confirmation is required. Google, Azure (Microsoft), and GitHub OAuth are disabled. The app checks the public Auth provider settings before starting OAuth and shows a provider-specific setup error when disabled. The marketplace schema, private bucket, and five Edge Functions are deployed to this project.

## Database and private storage

The marketplace migration is in `supabase/migrations/`. It creates `profiles`, `publisher_profiles`, `admin_roles`, `product_submissions`, `submission_files`, `products`, `wishlist`, and `moderation_logs`, enables RLS on each public table, creates the private `submission-quarantine` bucket, and defines private object policies.

The bucket is private with a 50 MiB per-object limit. Edge validation also limits submissions to 200 MiB total, checks filename extension and file signatures, and calculates SHA-256. It marks uploaded files as quarantined with scanner status `not_configured` because no malware-scanning service is connected. No customer download route is enabled.

The `private` schema is deliberately not exposed through the Data API. Its `is_softish_admin()` helper is called from RLS policies. The moderation RPC runs as `SECURITY INVOKER` and is executable only by `service_role`; the Edge Function checks the authenticated administrator role before it invokes that RPC. Ordinary users cannot write admin roles, moderation logs, product rows, or submission statuses.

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
supabase functions deploy withdraw-submission --project-ref nxkbvlifcveobynwviin
supabase functions deploy moderate-submission --project-ref nxkbvlifcveobynwviin
```

Keep `verify_jwt = true`. Supabase provides `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` to functions; the service-role key must remain server-side. If redeploying manually, deploy the shared files under `_shared/` with the selected function.

## Email and OAuth providers

Email/password signup, login, verification callbacks, password reset and password update are implemented with Supabase Auth. Review the Auth email-confirmation setting, configure a production SMTP sender and verify that confirmation and reset email templates use the requested redirect URLs before release.

Set the Supabase Auth **Site URL** to the deployed Pages origin. Replace `<USERNAME>` with the confirmed GitHub owner and add these redirect URLs to the Auth redirect allow list:

- `https://<USERNAME>.github.io/softish-store/auth/callback`
- `https://<USERNAME>.github.io/softish-store/auth/reset`
- `http://localhost:5173/auth/callback`
- `http://localhost:5173/auth/reset`

Then configure each provider in **Authentication → Sign In / Providers**. The provider callback registered with Google, Microsoft Entra, and GitHub is the Supabase callback URL shown on that provider's Supabase settings page (normally `https://nxkbvlifcveobynwviin.supabase.co/auth/v1/callback`). The app callback above is the post-auth redirect URL and must be allow-listed separately.

- **Google:** create a Web OAuth client in Google Cloud, authorize the Pages origin and `http://localhost:5173`, then add the Supabase callback URL as an authorized redirect URI. Enter the client ID and secret in Supabase.
- **Microsoft:** register an Entra application with the Supabase callback URL as its Web redirect URI. Enter the client ID and secret in Supabase. The app requests the `email` scope required by Supabase Azure Auth.
- **GitHub:** create an OAuth App, set its authorization callback to the Supabase callback URL, then enter its client ID and secret in Supabase.

Until each provider is enabled and its credentials are configured, provider buttons show the provider-specific Supabase configuration error and do not start a redirect. The auth settings endpoint has been checked and all three are currently disabled. Do not place provider secrets in the frontend or repository.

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
