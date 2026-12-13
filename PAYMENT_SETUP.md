# Cashfree Easy Split setup

## Architecture notice

Softish uses Cashfree Easy Split as a marketplace integration. Publishers receive Cashfree vendor profiles under the approved Softish marketplace setup; they do **not** connect unrelated independent merchant gateways. Cashfree processes checkout and settles the vendor share under its contract. Softish's configured commission is ₹0, but Cashfree processing and Easy Split charges may apply. Do not enable this for real buyers until Cashfree approves Softish and the downloadable software/game category in writing.

## Supabase Edge Function secrets

In Supabase Dashboard → Project Settings → Edge Functions → Secrets, configure these names. Use only Cashfree-provided credentials; never place them in frontend or GitHub Pages variables.

| Secret | Sandbox value |
| --- | --- |
| `CASHFREE_CLIENT_ID` | Cashfree sandbox App ID |
| `CASHFREE_CLIENT_SECRET` | Cashfree sandbox Secret Key |
| `CASHFREE_WEBHOOK_SECRET` | Optional separate webhook HMAC secret; when Cashfree uses the App Secret, omit this and the function uses `CASHFREE_CLIENT_SECRET` |
| `CASHFREE_ENVIRONMENT` | `sandbox` |
| `CASHFREE_API_VERSION` | `2026-01-01`, unless Cashfree gives the project another supported version |
| `CASHFREE_EASYSPLIT_ENABLED` | `true` only after the sandbox account has Easy Split enabled |
| `SOFTISH_PAYMENTS_ENABLED` | `true` to test sandbox checkout |
| `SOFTISH_PUBLIC_URL` | `https://softish.store` |

The Edge runtime provides Supabase's server-side URL/service credential. Do not copy a service-role key into any Vite environment variable. Verify the project-managed service key is present in the Edge runtime before deploying.

Live payments additionally require `CASHFREE_ENVIRONMENT=production`, production Cashfree credentials, and `SOFTISH_LIVE_PAYMENTS_APPROVED=true`. Set the last flag only after written Cashfree approval and the full sandbox test matrix. Keep `SOFTISH_PAYMENTS_ENABLED=false` while production is not approved.

## Webhook

Configure Cashfree to send signed order/payment and refund notifications to:

`https://nxkbvlifcveobynwviin.supabase.co/functions/v1/cashfree-webhook`

Subscribe to captured/success, failed, user-dropped/cancelled and refund status events available to the approved Easy Split account. Webhook event subscriptions and exact provider-side labels vary by Cashfree account; use the matching Cashfree dashboard event names. The handler verifies the raw-body signature, deduplicates deliveries, then re-fetches payments through the Cashfree API before granting access.

## Administrator access

Payment operations are protected by the database `admin_roles` table and RLS. The connected project currently has no administrator role assigned, so `/admin/payments` correctly denies all accounts. After confirming the owner's account email, bootstrap the first admin in the Supabase SQL Editor with:

```sql
insert into public.admin_roles (user_id, role)
select id, 'admin'
from auth.users
where lower(email) = lower('OWNER_LOGIN_EMAIL')
on conflict (user_id) do nothing;
```

Replace the placeholder with the owner login email. The query intentionally inserts nothing if no matching auth account exists. Do not grant an admin role to an unverified or unintended user.

## Deploying functions

Deploy the Edge Functions in this project after the migrations and secrets are configured:

- `cashfree-connect-vendor`
- `cashfree-refresh-vendor`
- `cashfree-disable-vendor`
- `cashfree-create-checkout`
- `cashfree-order-status`
- `cashfree-webhook` (JWT verification off only because Cashfree signs the request; the handler verifies that signature itself)
- `download-purchased-product`
- `request-payment-refund`
- `cashfree-process-refund`
- `cashfree-public-status` (public, returns only Boolean feature availability; it never returns credentials)
- updated `submit-submission`

Authenticated functions must retain JWT verification. The webhook must remain signature verified in the function code and must never be configured to trust an anonymous request.

## Sandbox test plan

After Cashfree provisions sandbox access and enables Easy Split:

1. Create a Cashfree vendor with sandbox test KYC and verify status becomes `ACTIVE`.
2. Submit and scan a paid test product; verify a vendor that is not active cannot publish or checkout.
3. Buy from a separate authenticated test buyer using Cashfree's current sandbox payment instruments.
4. Confirm the provider order split allocates the full price to the vendor, with no Softish split/commission.
5. Verify access stays locked after redirect alone and unlocks after provider API/webhook confirmation.
6. Exercise declined/failed, pending, cancelled, delayed webhook, duplicate event, invalid signature, wrong amount/currency/seller/order and a manually attempted entitlement write.
7. Test an unauthorized buyer download and another user's order access.
8. Submit a buyer refund request, process a full refund as its seller, verify the provider refund status, and confirm entitlement revocation only after success.
9. Test a duplicated refund call and a delayed refund webhook.

No sandbox or live transaction has been run from this workspace because Cashfree credentials and Easy Split approval are not available here. The pure validation tests cover signature, captured-status, amount/currency/order/vendor checks, duplicate event keys and download authorization; they do not replace Cashfree sandbox testing.

## Current limitations

- Cashfree approval, product-category permission, KYC, credentials, settlement timing and contract fee schedule are external requirements.
- Publisher onboarding currently assumes an Indian business vendor and collects bank/PAN details in the provider request. Confirm whether Cashfree allows Softish's intended publisher legal-entity types and amend the form/API to match the approved KYC process.
- Refunds currently support a full-order seller-authorized request through Softish. Partial refund, dispute evidence, chargeback response tooling and admin-initiated provider refunds are not implemented.
- No actual checkout/redirect/webhook/download end-to-end sandbox test was possible before credentials were supplied.
- A clean ClamAV scan is still a prerequisite for file delivery.
