# Softish Store payment architecture decision

Research date: 13 December 2026. Softish is targeting **Cashfree Easy Split** after the owner explicitly allowed a marketplace architecture. This changes the earlier seller-owned gateway preference.

## Decision and scope

Easy Split is Cashfree's marketplace vendor settlement product. Softish's Cashfree merchant account creates the payment order, while a vendor profile is associated with the seller and order split. This is **not** an independent publisher-owned payment gateway connection. Cashfree collects the buyer payment through the platform's integration and applies the configured split to the vendor. The implementation sends 100% of the listed price to the seller vendor and sets Softish's platform amount to zero. Cashfree processing/service fees may still apply; they are not Softish commission.

The code implements the target architecture, but it is not yet an enabled payment service. Cashfree must approve Softish for Easy Split and the sale of legitimate downloadable games/software, provision sandbox credentials, and approve production/KYC/contractual setup. Public material alone cannot confirm Softish's commercial eligibility. Live payment code has a second production gate so credentials alone cannot enable live sales.

## Compatibility comparison

| Provider / model | Relevant supported capability | Decision for this project |
| --- | --- | --- |
| **Cashfree Easy Split** | Cashfree documents vendor onboarding, order-level `order_splits`, payment status APIs, signed webhooks, and refunds with refund splits. Its model is explicitly a platform/marketplace vendor settlement flow. | **Selected marketplace architecture**, since the owner authorized a change from independent seller-owned gateways. Requires Cashfree Easy Split approval, seller/vendor KYC, and business/category approval. It does not meet the previous strict rule that each seller processes charges through their own unrelated merchant account. |
| **Razorpay Route** | Marketplace linked accounts and transfer settlement. | Not selected: it is the split/marketplace model that the earlier architecture prohibited; it also needs provider approval and seller onboarding. |
| **Cashfree ordinary merchant account per publisher** | Standard merchant payment APIs for that merchant. | Not selected: public material reviewed did not establish an approved delegated Softish integration across unrelated merchant accounts. Ordinary seller keys should not be collected or reused. |
| **PayU Split / other marketplace split products** | Marketplace settlement products. | Not selected. They also require a platform/marketplace agreement; no need to add a second integration before Cashfree eligibility is established. |
| **Stripe India** | Domestic marketplace payments subject to invite/access restrictions. | Not selected for the Indian launch because UPI support/availability for Indian accounts does not meet the required local method mix in the public material reviewed. |

## Fees, settlement and buyer methods

Cashfree's Easy Split pricing page describes Easy Split service charges in addition to standard payment collection charges. Its published indicative order-value pricing may change and does not replace the final merchant contract. Exact processing fees, settlement schedule, refund handling and any reserves/holds must be confirmed in Softish's Cashfree offer before launch. Vendor settlements are subject to Cashfree's schedule and onboarding status. Softish's configured marketplace share is zero; that does **not** mean payments are fee-free or that Softish has no platform/merchant obligations.

The integration uses Cashfree hosted checkout; UPI, cards and other methods depend on the merchant account, checkout configuration, buyer context, and provider enablement. The current implementation does not collect card or UPI credentials. It does not promise a particular payment method until Cashfree confirms it for the approved account.

## Implementation and release gates

- A publisher starts Cashfree vendor onboarding from Payment Settings. Bank/PAN details are posted to the Cashfree Edge Function request and are not stored in Softish tables or browser persistence.
- Paid products require Cashfree vendor `ACTIVE` status both when the submission is approved and again at checkout.
- The checkout Edge Function validates the product, private scan result, current price, publisher and vendor, then creates a unique Cashfree order with a full seller split and ₹0 Softish share.
- Signed webhook events are idempotently recorded. On a success event the server also fetches Cashfree order/payment status, validates the exact amount, INR currency, order reference and vendor split, then invokes a service-role-only transaction that creates an entitlement.
- A buyer return redirect is not payment evidence. The return page polls a server endpoint that checks the provider; the webhook/provider API remain authoritative.
- Paid files remain in private quarantine storage. The download Edge Function requires the buyer's active entitlement and a clean scan before it issues a short-lived signed URL.
- Full refund requests are buyer-visible and require seller action. A refund is submitted through Cashfree with a full vendor refund split. Entitlement is revoked only after provider success. Refunds initiated outside Softish are surfaced for admin reconciliation rather than silently treated as verified.
- New payments, onboarding and refunds stay unavailable until the corresponding Edge secrets and feature flags are set. Production additionally requires explicit provider/business approval and `SOFTISH_LIVE_PAYMENTS_APPROVED=true`.

## Provider setup still required

1. Softish's eligible merchant/business representative must apply to Cashfree for Easy Split and accurately disclose the digital games/software marketplace model and product distribution approach.
2. Get written confirmation that legitimate downloadable software/games, the seller vendor onboarding API, the expected payment methods and the planned refund workflow are approved.
3. Complete Cashfree's merchant onboarding, KYC and service agreement. Publishers must independently complete the vendor onboarding/KYC requested by Cashfree.
4. Obtain sandbox App ID and Secret Key. Add them only to Supabase Edge Function secrets (not `.env.local`, Vite variables, GitHub Pages variables, database rows or git). See [`PAYMENT_SETUP.md`](./PAYMENT_SETUP.md).
5. Configure the Cashfree webhook URL and event subscriptions in the approved Cashfree dashboard.
6. Run the sandbox test plan. Keep production flags off until the provider approves the exact Softish business and the end-to-end sandbox run succeeds.

## Official documentation

- [Cashfree Easy Split overview](https://www.cashfree.com/docs/api-reference/payments/latest/split/easy-split-overview)
- [Cashfree Create Order and `order_splits`](https://www.cashfree.com/docs/api-reference/payments/latest/orders/create-order)
- [Cashfree Create Vendor and KYC onboarding](https://www.cashfree.com/docs/api-reference/payments/latest/easy-split/create-vendor)
- [Cashfree Get Vendor status](https://www.cashfree.com/docs/api-reference/payments/latest/easy-split/get-vendor-all-details)
- [Cashfree webhook signature verification](https://www.cashfree.com/devstudio/preview/pg/tools/webhookVerification)
- [Cashfree Create Refund and `refund_splits`](https://www.cashfree.com/docs/api-reference/payments/latest/refunds/create-refund)
- [Cashfree merchant terms](https://www.cashfree.com/tnc)
- [Cashfree Easy Split pricing](https://www.cashfree.com/easy-split/split-payment-gateway/)
