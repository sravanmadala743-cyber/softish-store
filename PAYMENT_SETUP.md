# Cashfree seller-owned payment setup

## Current status

Cashfree publicly documents a Partner Platform OAuth integration for software partners. A publisher can authorize a partner platform to process payments on their behalf without giving the platform their Cashfree password or ordinary merchant API keys. The documented flow supports UPI intent and hosted checkout (which can display cards and UPI), server-side order/payment APIs, signed partner webhooks, merchant unlink events and token revocation.

Softish is not registered or approved as a Cashfree software/Embedded Partner and has no Partner API Key, OAuth app credentials, authorized webhook or sandbox account. Cashfree's public Partner Terms also say already-onboarded merchants do not qualify as “Qualified Referrals,” while the OAuth guide describes businesses connecting Cashfree accounts. Cashfree must clarify in writing whether pre-existing publisher accounts may use OAuth under Softish's specific partner arrangement, and approve the marketplace and legitimate downloadable game/software categories. Do not infer eligibility from the technical OAuth documentation alone.

Until that provider boundary is resolved and the full sandbox flow is tested:

- Seller account linking and checkout are disabled.
- New paid product submissions and paid product/price changes are rejected.
- Free and listing-only products remain available.
- Legacy Easy Split endpoints are retired; the old webhook returns HTTP 410.
- Historical payment records, refunds, audit logs, connections and entitlements are retained.
- No seller credentials are collected by Softish.

The publisher UI and tutorial are at `/publisher/payments` and `/publisher/payments/cashfree-guide`.

## India data residency blocker

The connected Supabase project is in Tokyo (`ap-northeast-1`). Cashfree's [Partner Terms, clause 13.12](https://www.cashfree.com/partner-tnc/) require Cashfree Information to be stored and processed on servers in India and prohibit transfer/access outside India without Cashfree's prior written approval. This applies before the OAuth/payment integration can use that project for seller tokens, payment requests, transaction/webhook payloads, or other Cashfree Information. The current payment integration is disabled; this project has not been approved for that data flow.

Before enabling Cashfree, Softish needs either:

1. **Written Cashfree approval** covering the exact Tokyo-hosted Supabase data, processing, access and transfer arrangement; or
2. **An India-hosted payment data path** that keeps Cashfree Information, processing, logs, backups and authorized access in India. This could be a separate India-hosted backend/database or a project migration, subject to Cashfree confirming the full topology.

Supabase documents that a project's primary region cannot be changed in place. Moving the current project means creating a new project in the desired region (Mumbai is `ap-south-1`) and migrating/reconfiguring it. That would affect more than payments: Auth, Storage, function secrets, URLs, OAuth callbacks, publisher uploads and deployment configuration all need planned migration and verification. No new project has been created and no production migration was attempted. See [Supabase regions](https://supabase.com/docs/guides/platform/regions), [changing a project's region](https://supabase.com/kb/troubleshooting/change-project-region-eWJo5Z), and [regional Edge Function invocations](https://supabase.com/docs/guides/functions/regional-invocation). Pinning only an Edge Function to Mumbai would not relocate the current Tokyo database or storage.

## Cashfree compatibility

### Ordinary seller merchant keys

Do not accept seller App IDs, activation keys or secret keys in Softish. Cashfree's [merchant terms](https://www.cashfree.com/tnc) require appropriate agreements and KYC for service activation, and restrict sharing/third-party use of merchant activation keys. A merchant's normal API integration for its own website does not itself authorize using those keys on a separate marketplace.

### Partner OAuth

Cashfree's [Partner Platform OAuth guide](https://www.cashfree.com/docs/partners/embedded/oauth-flow) explicitly describes payment processing for businesses through a partner platform without credential sharing. Cashfree says the platform must register as a software partner, receive access to the Partner Dashboard, configure an OAuth app and webhook, and obtain a Partner API Key, OAuth Client ID and OAuth Client Secret. Its [gateway integration guide](https://www.cashfree.com/docs/partners/embedded/integration/gateway-integration) documents UPI, cards, partner authentication, seller identifiers in partner webhooks, payment events and signature verification.

Cashfree's [Partner Terms](https://www.cashfree.com/partner-tnc/) require Cashfree KYC/approval and a merchant agreement for referred businesses, subject to Cashfree's acceptance. They also state existing Cashfree merchants are not eligible as Qualified Referrals. Cashfree must confirm how that clause applies to the OAuth account-linking guide and whether Softish can connect publishers who already independently opened accounts. Cashfree must also confirm whether the marketplace's legitimate downloadable goods and seller-direct settlement model are eligible. Softish will not fall back to Easy Split, ordinary key collection or a Softish-owned merchant account.

## Required Cashfree approval and configuration

Before enabling integration, Cashfree must confirm in writing:

1. Softish is accepted as a software/Embedded Partner for the Softish Store marketplace.
2. The OAuth partner account may process orders for the relevant sellers, including the eligibility of sellers who already have Cashfree accounts.
3. Sellers remain the merchant/account holder and transaction funds settle to their own Cashfree settlement account without Softish collecting or distributing seller funds.
4. Legal downloadable games/software sold through a third-party storefront are eligible for the requested accounts and payment methods.
5. The exact OAuth authorization, code exchange, refresh, status and unlink API details and any additional account restrictions.
6. The authoritative payment webhook events, signature scheme/key, seller identity field, payment retrieval endpoint, captured/success state and refund lifecycle.
7. Sandbox and production access, UPI/card eligibility, provider fees, settlement terms, required KYC, reserves and partner obligations.

Cashfree's published guide lists Partner API Key, OAuth Client ID/Secret and a configured partner webhook as prerequisites. Once issued, store partner secrets only in an approved server-side secrets system located in India, unless Cashfree approves another location in writing; do not put them in this Tokyo project's Edge Function secrets, Vite variables, browser storage or logs. Seller OAuth access/refresh tokens must be encrypted server-side in the approved India-hosted path, isolated by publisher, rotated atomically and revoked on unlink/disconnect. Do not deploy a token flow until Cashfree supplies/validates the exact endpoint contract, approves the business use, and the data residency requirement is met.

## Seller tutorial

1. **Apply for a merchant account.** Use [Cashfree merchant signup](https://merchant.cashfree.com/merchants/signup). Describe your actual legal business and that you publish downloadable software/games through Softish. Do not claim Softish is already an approved Cashfree integration.
2. **Confirm eligibility first.** Ask Cashfree whether your product category and this marketplace model are permitted, and whether an already-open Cashfree account may be connected through Partner OAuth. Cashfree's public Partner Terms contain an existing-merchant referral restriction, so get an answer for your own case.
3. **Complete Cashfree KYC.** Follow the identity, business and tax documentation shown in your Cashfree application. Cashfree determines required documents and may request additional information.
4. **Verify your bank account.** Add a bank account you own or are authorized to represent through Cashfree's own account flow. Softish does not collect bank details or manage settlement accounts.
5. **Activate payment methods.** Ask Cashfree which UPI and card methods are approved for your seller account and business category. Availability is account-specific.
6. **Do not create or paste API credentials into Softish.** The intended integration uses Cashfree OAuth consent. It does not ask a seller to send merchant API keys to the publisher dashboard.
7. **Test mode.** Cashfree documents a separate [Embedded Partner sandbox](https://www.cashfree.com/docs/partners/embedded/integration/gateway-sandbox-environment). Softish must first receive partner sandbox credentials and complete the backend integration. The Softish test option is currently unavailable.
8. **Resolve the data location before authorizing.** Cashfree Information must not be handled by the Tokyo Supabase project unless Cashfree first approves that arrangement in writing. Softish must provide an approved India-hosted payment backend/storage path before sending OAuth codes, tokens, payment payloads or webhook data.
9. **Authorize Softish when enabled.** The planned flow will send you to a Cashfree consent screen for the requested `read_write` scope. Review and approve there. Cashfree redirects a short-lived authorization code to the redirect URL registered in the partner OAuth app. Softish does not currently have a registered redirect endpoint; do not use an example URL from documentation.
10. **Webhook verification.** Cashfree's OAuth guide lists `payment.success`, `payment.failed`, and `merchant.unlinked`; its partner gateway guide also describes payment/refund events. Softish must configure its production webhook from the Partner Dashboard and validate its signature before any event can affect an order. There is no active Softish seller webhook URL yet. Do not use the retired Easy Split webhook.
11. **Verify and test a sandbox purchase.** After the connection feature is enabled, confirm the dashboard reports a successful server-side merchant status check. Run a test order and verify the seller identity, Softish order ID, amount, currency and captured status through Cashfree's API/webhook. A return URL is never proof of payment.
12. **Go live only after approval.** Cashfree must approve your merchant account and live methods, and Softish must pass partner production onboarding and sandbox tests. Do not use live credentials on a sandbox connection.
13. **Settlements and fees.** Cashfree determines your processing fees, settlements and account terms. In the intended seller-owned model, payments settle to your own Cashfree account, provider fees are yours, and Softish takes ₹0 marketplace commission. Confirm settlement timing with Cashfree.
14. **Refunds and disputes.** Follow Cashfree's merchant agreement and your published product/refund terms. Cashfree OAuth may grant the partner permission to manage refunds, but Softish's seller refund tooling is not active. Do not assume Softish can reverse a settlement.

For official dashboard steps, use Cashfree's [OAuth guide](https://www.cashfree.com/docs/partners/embedded/oauth-flow), [Partner Terms](https://www.cashfree.com/partner-tnc/) and [merchant terms](https://www.cashfree.com/tnc). Dashboard fields and available methods may change; follow the screens Cashfree currently presents rather than relying on copied navigation labels.

## Historical data and migration

The Easy Split connection, checkout, order-status, refund and webhook functions are disabled. The paid-product database guard is additive and preserves existing rows; no historical payment/order/refund/entitlement records are deleted or rewritten. Existing paid catalog entries, if any, do not become purchasable through the retired checkout. Do not delete old provider records or secrets until legal/financial retention requirements and migration completeness are reviewed.

No seller-owned Cashfree connection, test payment, signed partner webhook or automated entitlement has been tested in this project. Do not claim the payment feature is operational.

## Official sources

- [Cashfree Partner Platform OAuth](https://www.cashfree.com/docs/partners/embedded/oauth-flow)
- [Cashfree Embedded Gateway integration and partner webhooks](https://www.cashfree.com/docs/partners/embedded/integration/gateway-integration)
- [Cashfree Embedded Partner sandbox](https://www.cashfree.com/docs/partners/embedded/integration/gateway-sandbox-environment)
- [Cashfree merchant terms](https://www.cashfree.com/tnc)
- [Cashfree Partner Terms](https://www.cashfree.com/partner-tnc/)
- [Cashfree merchant signup](https://merchant.cashfree.com/merchants/signup)
- [Supabase regions and data residency](https://supabase.com/docs/guides/platform/regions)
- [Supabase project region migration guidance](https://supabase.com/kb/troubleshooting/change-project-region-eWJo5Z)
- [Supabase regional Edge Function invocations](https://supabase.com/docs/guides/functions/regional-invocation)
