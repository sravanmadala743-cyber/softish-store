import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { canGrantDownload } from "../supabase/functions/_shared/payment-core.mjs";
import { normalizeGumroadProductUrl } from "../src/lib/externalCheckout.ts";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("private downloads require an active listing and a clean scan", () => {
  const cleanFreeProduct = { productStatus: "active", pricingStatus: "free", entitlement: false, malwareScanStatus: "clean", safetyStatus: "scanned" };
  const cleanPaidProduct = { ...cleanFreeProduct, pricingStatus: "paid", entitlement: true };
  assert.equal(canGrantDownload(cleanFreeProduct), true);
  assert.equal(canGrantDownload(cleanPaidProduct), true);
  assert.equal(canGrantDownload({ ...cleanPaidProduct, entitlement: false }), false);
  assert.equal(canGrantDownload({ ...cleanFreeProduct, productStatus: "suspended" }), false);
  assert.equal(canGrantDownload({ ...cleanFreeProduct, malwareScanStatus: "pending" }), false);
  assert.equal(canGrantDownload({ ...cleanFreeProduct, safetyStatus: "quarantined" }), false);
});

test("Gumroad checkout links are canonical and limited to product pages", () => {
  assert.equal(normalizeGumroadProductUrl("https://publisher.gumroad.com/l/my-game_1"), "https://publisher.gumroad.com/l/my-game_1");
  assert.equal(normalizeGumroadProductUrl("https://gumroad.com/l/software"), "https://gumroad.com/l/software");
  for (const url of [
    "http://publisher.gumroad.com/l/game",
    "https://gumroad.com.evil.test/l/game",
    "https://publisher.gumroad.com/p/game",
    "https://publisher.gumroad.com/l/game?redirect=https://evil.test",
    "https://publisher.gumroad.com/l/game#fragment",
    "https://user:password@publisher.gumroad.com/l/game",
    "https://publisher.gumroad.com:444/l/game",
  ]) assert.equal(normalizeGumroadProductUrl(url), null, url);
  assert.equal(normalizeGumroadProductUrl("https://publisher.gumroad.com:443/l/game"), "https://publisher.gumroad.com/l/game");
  assert.equal(normalizeGumroadProductUrl(""), null);
});

test("the public Cashfree status remains disabled", async () => {
  const source = await read("../supabase/functions/cashfree-public-status/index.ts");
  assert.match(source, /vendorOnboardingEnabled:\s*false/);
  assert.match(source, /checkoutEnabled:\s*false/);
  assert.match(source, /sellerOwnedConnectionSupported:\s*false/);
  assert.match(source, /paymentDataRegion:\s*"ap-northeast-1"/);
  assert.match(source, /indiaDataResidencyCompatible:\s*false/);
  assert.match(source, /Cashfree Information to be stored and processed in India/);
  assert.match(source, /Cashfree Partner Platform OAuth/);
});

test("publisher setup explains Gumroad checkout and its external fulfillment boundary", async () => {
  const ui = await read("../src/pages/PaymentPages.tsx");
  const setup = await read("../PAYMENT_SETUP.md");
  assert.match(ui, /Paid listings link to your own Gumroad product page/);
  assert.match(ui, /does not receive the payment, verify the Gumroad transaction/);
  assert.match(setup, /India-based accounts created now cannot configure bank payouts/);
  assert.match(setup, /Softish cannot confirm an individual Gumroad transaction/);
  assert.match(setup, /Gumroad purchases do not create a Softish entitlement/);
  assert.match(setup, /Softish's file scan does not inspect or attest to the file that Gumroad later serves/);
});

test("all legacy Easy Split entry points refuse new payment operations", async () => {
  const functions = [
    "cashfree-connect-vendor", "cashfree-refresh-vendor", "cashfree-disable-vendor",
    "cashfree-create-checkout", "cashfree-order-status", "cashfree-process-refund", "request-payment-refund",
  ];
  for (const name of functions) {
    const source = await read(`../supabase/functions/${name}/index.ts`);
    assert.match(source, /status:\s*503/);
    assert.doesNotMatch(source, /order_splits|easy-split\/vendors|CASHFREE_CLIENT_SECRET/);
  }
  const webhook = await read("../supabase/functions/cashfree-webhook/index.ts");
  assert.match(webhook, /status:\s*410/);
  assert.doesNotMatch(webhook, /verifyCashfreeWebhookSignature|CASHFREE_WEBHOOK_SECRET/);
});

test("paid listings require a Gumroad URL and never create Softish paid entitlements", async () => {
  const migration = await read("../supabase/migrations/20261213190100_enable_external_gumroad_checkout.sql");
  const submit = await read("../supabase/functions/submit-submission/index.ts");
  const productPage = await read("../src/pages/ProductPage.tsx");
  assert.match(migration, /products_external_checkout_check[\s\S]*pricing_status = 'paid'[\s\S]*gumroad/);
  assert.match(migration, /products[\s\S]*external_checkout_url/);
  assert.match(migration, /external_checkout_url\)\s*values[\s\S]*submission\.external_checkout_url/);
  assert.match(submit, /Paid listings require a valid HTTPS Gumroad product page/);
  assert.match(submit, /gumroadRightsConfirmed !== true/);
  assert.match(submit, /external_checkout_url: externalCheckoutUrl/);
  assert.match(submit, /price_amount_minor: null/);
  assert.match(productPage, /Continue to Gumroad/);
  assert.match(productPage, /does not receive payment data, verify the transaction, create a purchase entitlement/);
  assert.doesNotMatch(productPage, /cashfree-create-checkout/);
});

test("external paid listings cannot bypass private-download entitlement checks", () => {
  const scannedExternalListing = { productStatus: "active", pricingStatus: "paid", entitlement: false, malwareScanStatus: "clean", safetyStatus: "scanned" };
  assert.equal(canGrantDownload(scannedExternalListing), false);
  assert.equal(canGrantDownload({ ...scannedExternalListing, entitlement: true }), true);
});
