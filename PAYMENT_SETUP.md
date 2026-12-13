# Softish external checkout setup

## Current implementation

Paid product pages may link to the publisher's own Gumroad product page. Gumroad hosts checkout, receives the buyer's payment, issues the receipt and provides the paid download. A publisher does not connect credentials to Softish, and Softish does not need its own merchant account for this link-out flow.

This is deliberately **not** an integrated Softish payment system:

- Softish does not create a payment order or receive a Gumroad webhook.
- Softish cannot confirm an individual Gumroad transaction or show Gumroad sales in its account purchase history.
- Gumroad purchases do not create a Softish entitlement and do not unlock files in Softish Storage.
- The buyer returns to Gumroad for receipts, downloads and purchase support.
- Softish takes ₹0 marketplace commission. Gumroad's seller fees and payout rules apply separately.

## Publisher guide

1. **Open your own Gumroad account.** Register directly with Gumroad using accurate personal or business information. Complete the identity and payout verification Gumroad requests.
2. **Check eligibility and payouts before listing.** Gumroad determines which products and countries are eligible. Its current payout guide says India-based accounts created now cannot configure bank payouts in Gumroad; PayPal is the payout route offered instead. Confirm that your own PayPal account can receive payouts before publishing.
3. **Create a digital product.** In Gumroad, add your product, explain what the customer receives, set the current price and upload the exact files customers should receive. Keep the version, platform and license details current.
4. **Publish and copy the product URL.** Gumroad says the product URL can be copied from the product dashboard or its Share tab. A normal product page looks like `https://publisher.gumroad.com/l/product`.
5. **Submit the same product on Softish.** Choose **Paid · Gumroad checkout** in the Softish publisher form and paste that Gumroad product page. Softish accepts only HTTPS Gumroad `/l/` product URLs; no API keys or webhook secrets are requested.
6. **Test checkout and delivery on Gumroad.** Use Gumroad's documented test-purchase process. Check the buyer-facing current price, available payment methods, receipt and file delivery there. Softish cannot see the result of that test.
7. **Maintain both pages.** Gumroad controls product price, availability, payment methods, checkout, refunds and paid file delivery. Update or withdraw the Softish listing if its Gumroad page or product changes.

Softish requires an uploaded distribution file for its own submission checks. That upload stays in Softish's private storage. It is separate from Gumroad: publishers must also upload the exact customer release to Gumroad. Softish's file scan does not inspect or attest to the file that Gumroad later serves.

For paid submissions, publishers must confirm they control the linked Gumroad product page and have rights to sell the product there. This is a publisher declaration; Softish does not sign in to Gumroad or independently verify page ownership.

## Fees and settlements

Gumroad's published direct-sale fee is 10% + $0.50 per transaction, plus payment-processing fees for card sales. Gumroad Discover sales have a separate published fee. Gumroad's current help page states that PayPal payouts are paid in USD and incur a 2% payout fee; payout eligibility, minimum balances, verification and timing apply. These charges are Gumroad's, not a Softish marketplace commission. See the current [Gumroad fee schedule](https://gumroad.com/help/article/66-gumroads-fees) and [payout guide](https://gumroad.com/help/article/13-getting-paid) before setting product prices.

Gumroad describes itself as merchant of record for eligible transactions conducted through its services. Its terms, seller eligibility rules, tax handling, refund and chargeback processes govern those transactions. Softish does not receive, hold, split or settle the sale proceeds.

## Product eligibility and seller responsibility

Only publish products you own or have permission to distribute. Gumroad's [prohibited products guidance](https://gumroad.com/help/article/155-things-you-cant-sell-on-gumroad) prohibits reselling products you did not create, including certain software keys and Steam keys. Gumroad decides whether your specific content and account are eligible. Each publisher is responsible for their product rights, support, accurate description and current external listing.

## Official Gumroad references

- [Create and share a product URL](https://gumroad.com/help/article/136-find-your-products-url)
- [Integrate Gumroad into a website](https://gumroad.com/help/article/44-build-gumroad-into-your-website)
- [Test a purchase](https://gumroad.com/help/article/62-testing-a-purchase)
- [Payment methods and getting paid](https://gumroad.com/help/article/13-getting-paid)
- [Fees](https://gumroad.com/help/article/66-gumroads-fees)
- [Terms of Service](https://gumroad.com/terms)
- [Prohibited products](https://gumroad.com/help/article/155-things-you-cant-sell-on-gumroad)

## Retired Cashfree integration

Cashfree checkout, seller connection and refund endpoints remain disabled. The old Cashfree ledger tables and historical records remain in place; the Gumroad external-link flow does not read or alter them. Cashfree's conditional Partner OAuth review is preserved in [PAYMENTS_RESEARCH.md](./PAYMENTS_RESEARCH.md) for historical context only. It is not part of the active checkout setup.
