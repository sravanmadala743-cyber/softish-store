import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { canGrantDownload } from "../supabase/functions/_shared/payment-core.mjs";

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

test("the public payment status keeps Cashfree seller onboarding and checkout disabled", async () => {
  const source = await read("../supabase/functions/cashfree-public-status/index.ts");
  assert.match(source, /vendorOnboardingEnabled:\s*false/);
  assert.match(source, /checkoutEnabled:\s*false/);
  assert.match(source, /sellerOwnedConnectionSupported:\s*false/);
  assert.match(source, /paymentDataRegion:\s*"ap-northeast-1"/);
  assert.match(source, /indiaDataResidencyCompatible:\s*false/);
  assert.match(source, /Cashfree Information to be stored and processed in India/);
  assert.match(source, /Cashfree Partner Platform OAuth/);
});

test("publisher payment setup explains the documented OAuth path and current approval boundary", async () => {
  const ui = await read("../src/pages/PaymentPages.tsx");
  const setup = await read("../PAYMENT_SETUP.md");
  assert.match(ui, /Partner Platform OAuth/);
  assert.match(ui, /existing Cashfree merchants/);
  assert.match(ui, /paid listing submission stay disabled/);
  assert.match(ui, /India data residency/);
  assert.match(ui, /ap-northeast-1/);
  assert.match(setup, /Partner API Key, OAuth Client ID and OAuth Client Secret/);
  assert.match(setup, /Tokyo \(`ap-northeast-1`\)/);
  assert.match(setup, /Do not use the retired Easy Split webhook/);
  assert.match(setup, /No seller-owned Cashfree connection, test payment/);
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

test("paid products are denied in the database and submission endpoint", async () => {
  const migration = await read("../supabase/migrations/20261213170000_disable_paid_listings_without_authorized_provider.sql");
  const submit = await read("../supabase/functions/submit-submission/index.ts");
  assert.match(migration, /pricing_status = 'paid'[\s\S]*raise exception/);
  assert.match(submit, /if \(pricingStatus === "paid"\)[\s\S]*return json\([\s\S]*409\)/);
});
