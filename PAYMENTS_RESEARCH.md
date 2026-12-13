# Payment provider alternatives and external Gumroad path

Research was checked against official provider documentation on 13 December 2026. This is a technical product decision, not provider approval or legal advice.

## Decision for a no-Softish-account alternative

Softish now supports **publisher-provided external Gumroad product links** for paid listings. Gumroad documents local buyer methods including UPI in India, cards and its own hosted product/checkout and digital delivery. A publisher creates and maintains their own Gumroad product page; Softish only links to it. No Softish Cashfree/Gumroad merchant account, API secret, webhook, owner onboarding or seller credential storage is required for this link-out flow.

This is not a server-integrated payment system. Gumroad is merchant of record and receives/handles sales through its service. It handles checkout and delivery to the buyer. Softish does not receive a webhook, verify the transaction, create an order or entitlement, show Gumroad purchases in Softish history, or unlock the Softish-hosted paid upload. The submitted Softish binary remains a private screening copy; the publisher must separately upload the customer release to Gumroad. Softish's scan does not cover the file Gumroad serves.

Gumroad's official [getting paid guide](https://gumroad.com/help/article/13-getting-paid) says it accepts local methods such as UPI in India depending on the buyer's location, and says newly created India-based accounts cannot configure bank payouts in Gumroad; PayPal is the payout option offered. Gumroad's [fee schedule](https://gumroad.com/help/article/66-gumroads-fees) publishes 10% + $0.50 for direct sales plus card processing, and 30% for Gumroad Discover sales. The seller is responsible for understanding Gumroad fees, account eligibility and payout terms; Softish's own marketplace commission remains ₹0.

Gumroad's terms designate Gumroad as merchant of record for transactions through its service and describe access from Gumroad's site or a supplier's own site. The Softish implementation uses a plain external product-page link only; it does not claim an API or marketplace partnership. Publishers must follow Gumroad's current terms and product eligibility rules. In particular, Gumroad prohibits reselling products the seller did not create, including certain software keys and Steam keys. Gumroad's [terms](https://gumroad.com/terms), [fees](https://gumroad.com/help/article/66-gumroads-fees), [payout guide](https://gumroad.com/help/article/13-getting-paid), [product URL guide](https://gumroad.com/help/article/136-find-your-products-url), and [prohibited products](https://gumroad.com/help/article/155-things-you-cant-sell-on-gumroad) should be reviewed before sellers rely on it.

| Option | Officially documented facts | Fit for no-owner-setup goal |
| --- | --- | --- |
| Gumroad seller product page | UPI may be offered to Indian buyers; cards and hosted digital-product delivery; Gumroad is MoR, takes its published fees, and pays sellers under its payout rules. | **Implemented as external checkout.** Seller creates the page, Softish links out. No Softish account or integration keys. No Softish transaction verification or entitlement. |
| itch.io Direct to you | itch.io documents direct-to-creator payments through PayPal or Stripe; its page lists those methods and says the seller is MoR. It documents no UPI checkout method. | External marketplace listing is possible, but its documented payment options are a weaker match for Indian UPI buyers. Not integrated into Softish. |
| Cashfree Partner OAuth | Cashfree documents an approved software-partner OAuth path; Softish lacks approval/credentials and the current Supabase project is in Tokyo while Cashfree Partner Terms require India processing absent written permission. | **Not active.** Requires Softish owner/provider onboarding and resolution of the Cashfree data-location requirement. |

The active implementation is intentionally limited to an HTTPS Gumroad `/l/` product URL. It does not accept seller API keys, make provider API calls, treat redirects as payment proof, show a fake success state, create payment rows, or grant paid downloads. See [PAYMENT_SETUP.md](./PAYMENT_SETUP.md) for the publisher steps and limitations.

## Cashfree seller-owned compatibility review (historical)

Research checked against Cashfree's official developer documentation and published terms on 13 December 2026. This is a technical compatibility review, not legal advice or provider approval.

## Finding

There is an official **Software/Embedded Partner OAuth** integration for an approved platform. Cashfree says businesses can authorize the platform to process payments through their Cashfree accounts without sharing passwords or ordinary API credentials. The guide documents OAuth access/refresh tokens, order creation, UPI intent, hosted checkout (including cards and UPI), payment-status APIs, partner webhooks, payment success/failure and merchant-unlinked events. Partner webhook payloads identify the merchant and the integration guide documents signature verification/idempotency.

That is a real documented integration model and is materially different from seller API-key paste or Easy Split. It could fit a seller-authorized account model **if Cashfree approves Softish and confirms the exact seller eligibility and settlement arrangement**. It is not activated merely by public API docs.

There is a material terms question: Cashfree's public Partner Terms define Qualified Referral conditions and expressly exclude sellers already onboarded as Cashfree merchants. The OAuth guide says businesses using a software partner can authorize their Cashfree payment accounts. Cashfree must reconcile this for Softish and say whether pre-existing seller accounts can connect, or only newly referred/onboarded merchants. The partner docs require software partner registration, dashboard access, partner API key, OAuth client ID/secret and webhook configuration. Softish has none of these credentials or approvals.

Cashfree must also approve Softish's third-party marketplace and legitimate downloadable game/software business category. The public docs identify payment methods and mechanics but do not guarantee marketplace/category underwriting, direct seller settlements for Softish, account access or production approval. Do not implement around these unknowns.

## Data residency blocker

Cashfree's [Partner Terms, clause 13.12](https://www.cashfree.com/partner-tnc/) require Cashfree Information to be stored and processed on servers in India and prohibit transfer/access outside India without prior written Cashfree approval. Supabase confirms the connected project `nxkbvlifcveobynwviin` is in Tokyo (`ap-northeast-1`). Therefore this project is not cleared to store or process Cashfree seller OAuth tokens, payment requests, transaction/webhook payloads or other Cashfree Information. Payment endpoints remain disabled and no seller-owned Cashfree payment integration is active.

Before proceeding, obtain Cashfree's written approval for the exact cross-border data path, or isolate Cashfree Information and processing in an India-hosted service. Supabase says project regions cannot be changed in place; moving the existing project requires a new project and migration. A Mumbai Supabase project uses `ap-south-1`, but region pinning of only an Edge Function would not move the existing Tokyo database or Storage. Moving the whole Softish backend also affects Auth, files, functions, secrets and production configuration. No new project or migration has been started. See [Supabase regions](https://supabase.com/docs/guides/platform/regions), [project region migration](https://supabase.com/kb/troubleshooting/change-project-region-eWJo5Z) and [regional function invocation](https://supabase.com/docs/guides/functions/regional-invocation).

## Model comparison

| Model | What official materials establish | Assessment for Softish |
| --- | --- | --- |
| Seller enters normal merchant API keys in Softish | Cashfree merchant terms require KYC/appropriate service agreement and restrict key sharing/third-party-site use. | **Reject.** Do not collect or store seller App IDs/secrets. |
| Seller-authorized Cashfree Partner OAuth | Cashfree publishes OAuth for software partners to process business payments without credential sharing; partner registration and credentials are required. The public Partner Terms exclude existing merchants from Qualified Referral status. | **Potential fit, conditional.** Cashfree must approve Softish and resolve eligibility of existing seller accounts, direct settlement and digital goods. No credentials or approval exist here. |
| Cashfree Embedded Payments merchant onboarding / Easy Split | Platform APIs can onboard merchants and process via an Embedded Partner model; prior Softish implementation used Easy Split allocation. | **Not the requested current implementation.** Do not restore Easy Split, split allocation or Softish-held balances. Ask Cashfree whether OAuth with independently seller-owned accounts can meet requirements. |

## Required Cashfree answer

Before activation, Cashfree must confirm in writing that:

1. Softish can be registered/approved as a software partner for a marketplace selling legitimate downloadable games and software.
2. OAuth account linking may be used for the intended sellers, including any already-existing Cashfree merchants despite the published Qualified Referral restriction.
3. The seller remains the merchant and funds settle directly to the seller's own Cashfree settlement account; Softish neither receives, holds, splits nor distributes funds.
4. Cashfree permits the specific marketplace checkout and transaction initiation model.
5. Cashfree supplies/approves the exact OAuth authorization/token/refresh/status/unlink API contract, partner keys, webhook registration and signature scheme.
6. Payment API/webhook events include verifiable seller identity, Softish order reference, amount/currency and a captured/success state; API retrieval confirms final status.
7. UPI/card eligibility, seller fees, settlements, refunds, reserves, KYC and partner obligations for this model.
8. The exact hosting, storage, backup, logging, operational access and cross-border access design allowed for Cashfree Information, including whether Cashfree will approve the current Tokyo project or require India-only infrastructure.

## Implementation state

- Legacy Cashfree Easy Split connection, checkout, order-status, refund and webhook functions are replaced with explicit disabled responses; the old webhook returns 410.
- No seller credential collection or payment-token storage is implemented.
- New paid listing submissions are blocked in the UI, submission function and paid-product DB trigger. Free/listing-only entries remain available.
- Existing payment/order/refund/entitlement records are preserved; no financial data was deleted or rewritten.
- Publisher Payment Setup explains the conditional OAuth route, the Tokyo project data-residency block, and a detailed seller guide links official Cashfree and Supabase region guidance.
- No webhook URL is provided to sellers until Cashfree partner configuration exists.
- No Cashfree seller connection, sandbox order, webhook verification, refund or download entitlement flow has been tested. The project does not claim payments work.

## Safe next step

Cashfree must first onboard Softish as a software partner and answer the account eligibility, marketplace, digital goods and direct settlement questions above. Only then should server-side token custody, OAuth callbacks, seller payment connections, payment creation and webhook verification be implemented and tested with Cashfree's exact partner API contract. Existing records must remain untouched while that work is added.

The implementation also needs a Cashfree-approved data location. Do not store Cashfree Information in the existing Tokyo project unless Cashfree gives prior written approval. If a new India-hosted payment service/project is selected, map every flow (including Auth linkage, database, Storage, function execution, logs, backups and staff access) before enabling the OAuth path. Any Supabase project creation/migration is a separate production operation and may incur additional charges.

## Official sources

- [Cashfree Partner Platform OAuth guide](https://www.cashfree.com/docs/partners/embedded/oauth-flow)
- [Cashfree Embedded Gateway integration](https://www.cashfree.com/docs/partners/embedded/integration/gateway-integration)
- [Cashfree Embedded Partner sandbox](https://www.cashfree.com/docs/partners/embedded/integration/gateway-sandbox-environment)
- [Cashfree merchant terms](https://www.cashfree.com/tnc)
- [Cashfree Partner Terms](https://www.cashfree.com/partner-tnc/)
- [Cashfree Payment Gateway overview](https://www.cashfree.com/docs/payments/overview)
- [Supabase regions and data residency](https://supabase.com/docs/guides/platform/regions)
- [Supabase project region migration](https://supabase.com/kb/troubleshooting/change-project-region-eWJo5Z)
- [Supabase regional Edge Function invocations](https://supabase.com/docs/guides/functions/regional-invocation)
