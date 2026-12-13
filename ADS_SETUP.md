# Softish advertising setup

## Provider decision

The integration is prepared for Google AdSense. It is a web publisher network with an official ad-tag and a read-only reporting API. AdSense still reviews and approves both the publisher and site; this repository has no approval status, publisher ID, ad-unit IDs, ads or revenue connected. Google requires original, useful content and a good user experience. Softish's catalog currently needs real approved listings, and its marketplace routes require sign-in, so site review and crawler access are material approval risks. Keep ads disabled while those conditions remain unresolved.

The AdSense eligibility guide does not list a numeric traffic minimum. Alternatives screened were less suitable at this stage: Media.net requires an invitation, individual site approval, premium content and a reasonable existing visitor volume; Ezoic currently requires 250,000 monthly active users for new sites; Journey by Mediavine emphasizes premium traffic and requires its Grow setup. Softish has no public catalogue yet, so none of those approvals or traffic conditions can be assumed. AdSense is the simplest initial integration to keep dormant until the site is review-ready.

The AdSense eligibility guidance says applicants must be at least 18; if the owner is younger, a parent or guardian must apply with their own Google account and receives any payments. Google's country table currently lists international wire transfer for AdSense publishers in India; the account sets the payment threshold and applicable verification/tax steps. Ad revenue is not guaranteed.

## Placement rules in the application

One responsive unit is allowed at the end of each eligible page, after its useful content:

- Homepage: below the marketplace content, after the hero, product shelf, Softy welcome and discovery sections.
- Games/software/discover/search: after the catalogue results, only when matching approved products exist.
- Product details: after the full product information, well separated from purchase and download controls.

Every unit is visibly labelled “Advertisement” and links to “Why ads?”. No ad slot appears on `/auth`, auth callbacks, checkout/payment return, purchases, publisher, publish, admin, account, wishlist, download, error, `/why-ads` or `/who-is-softy` routes. No ad is inserted into a download or payment flow. The store's route-level allowlist, not a navigation link, gates script loading. Scripts load only near the slot. A blocked or unfilled slot is removed without a placeholder ad or redirect.

## Account and approval steps

1. An eligible adult owner (or the owner's parent/guardian when required) creates an AdSense account and submits `https://softish.store/` for review.
2. Add Google's supplied site verification/ad code using the method shown in AdSense. Do not activate the Softish slots until the site shows approved in the account.
3. In AdSense **Privacy & messaging**, configure the required privacy messages for the regions where Softish has visitors. Google's certified TCF CMP requirement applies to personalized ads in the EEA, UK and Switzerland; Google offers its own CMP messages. This project does not create a custom consent dialog or infer consent.
4. Create three responsive display ad units for the homepage, catalog and product details. Copy the public publisher ID (`ca-pub-…`) and each numeric ad-unit ID.
5. Add these GitHub repository **Actions variables** (not secrets):
   - `VITE_ADSENSE_CLIENT` — `ca-pub-` followed by 16 digits.
   - `VITE_ADSENSE_HOME_SLOT` — homepage ad-unit ID.
   - `VITE_ADSENSE_CATALOG_SLOT` — catalog/search ad-unit ID.
   - `VITE_ADSENSE_PRODUCT_SLOT` — product-detail ad-unit ID.
   - `VITE_ADSENSE_CONSENT_CONFIGURED` — set to `true` only after the approved account and its configured consent messages are live.
6. Deploy using GitHub Actions. When the public client ID is valid, the workflow writes `ads.txt` with Google's standard publisher line. Verify `https://softish.store/ads.txt` and AdSense's site status.
7. Review mobile and desktop pages and the ad placements in the AdSense account. Do not click your own ads or ask visitors to click or view them.

The consent-ready variable is only a deployment gate. It is not user consent and does not replace Google's privacy messaging, legal review, or consent signal handling. Google may process browser/device information when its script is enabled. Review the current policy and the site's privacy notice before activating ads. Until these setup steps are complete, no advertising request is made.

## Reporting panel

The administrator moderation page includes a manual, read-only 30-day reporting panel. It calls `adsense-report`, which validates the Supabase session, checks `public.admin_roles` on the server, exchanges a Google OAuth refresh token, and queries the AdSense Management API with the `adsense.readonly` scope. It returns only estimated earnings, impressions and clicks. It does not expose Google tokens or service-role credentials. The API does not provide per-page output from this aggregate query; URL-channel setup would be required for page-level reporting.

After creating an OAuth client and authorizing an account that has access to AdSense with the read-only scope, configure these Supabase Edge Function secrets:

- `ADSENSE_OAUTH_CLIENT_ID`
- `ADSENSE_OAUTH_CLIENT_SECRET`
- `ADSENSE_OAUTH_REFRESH_TOKEN`
- `ADSENSE_ACCOUNT_NAME` — `accounts/pub-` followed by the 16-digit publisher ID.

Enable the AdSense Management API in the Google Cloud project associated with that OAuth client. Never put these values in GitHub Actions variables, `.env`, Vite variables, frontend code or browser storage. Without the secrets, the panel reports “not configured”; it does not display sample metrics.

## Current limitations

- No AdSense publisher account, site approval, publisher ID, ad-unit IDs, consent message, reporting OAuth credentials or ad revenue is available in the development environment.
- The currently empty catalog and required sign-in can make Google's content/site review difficult. Do not remove the sign-in gate to try to influence approval; ask Google about its review options and wait for an explicit approval.
- Software marketplaces must follow Google's policies. Keep malware prohibited, product/download controls distinct, and ads away from download controls. Approval is Google's decision.
- `src/pages/InfoPage.tsx` marks the privacy information as a pre-release technical draft. Obtain appropriate owner/legal review and revise it to match the final account and consent configuration before enabling tracking.
- Google controls ad availability, invalid-traffic checks, payment threshold, verification and India wire-transfer eligibility. The application cannot promise impressions, earnings, relevance or payout timing.

## Official references

- [AdSense eligibility requirements](https://support.google.com/adsense/answer/9724)
- [Make sure your site is ready for AdSense](https://support.google.com/adsense/answer/7299563)
- [AdSense payment methods by country](https://support.google.com/adsense/answer/1714397)
- [AdSense program policies and ad labels/placement](https://support.google.com/adsense/answer/48182)
- [AdSense consent management requirements for EEA, UK and Switzerland](https://support.google.com/adsense/answer/13554116)
- [How Google Privacy & messaging CMP works](https://support.google.com/adsense/answer/16918505)
- [AdSense Management API reports.generate](https://developers.google.com/adsense/management/reference/rest/v2/accounts.reports/generate)
- [AdSense Management API report response fields](https://developers.google.com/adsense/management/reference/rest/v2/ReportResult)
- [Media.net publisher program review and content requirements](https://g-contextualads-origin.media.net/about.php)
- [Ezoic current traffic requirements](https://support.ezoic.com/kb/article/why-join-ezoic)
- [Journey by Mediavine publisher overview](https://get.journeymv.com/start-your-journey-2/)
