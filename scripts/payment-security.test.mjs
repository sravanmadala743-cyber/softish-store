import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  asMinorUnits,
  canGrantDownload,
  cashfreeEventKey,
  verifyCashfreeCapture,
  verifyCashfreeWebhookSignature,
} from "../supabase/functions/_shared/payment-core.mjs";

const expected = {
  amount_minor: 49900,
  seller_share_minor: 49900,
  platform_fee_minor: 0,
  currency: "INR",
  provider_order_id: "sf_testorder1",
  provider_vendor_id: "sfv_testvendor1",
  provider_payment_id: null,
};
const order = {
  order_id: expected.provider_order_id,
  order_status: "PAID",
  order_amount: 499,
  order_currency: "INR",
  order_splits: [{ vendor_id: expected.provider_vendor_id, amount: 499 }],
};
const success = {
  cf_payment_id: "cfpay_123",
  order_id: expected.provider_order_id,
  payment_status: "SUCCESS",
  payment_amount: 499,
  payment_currency: "INR",
  payment_group: "upi",
};

test("accepts only captured Cashfree payment with the exact seller split", () => {
  assert.equal(verifyCashfreeCapture(order, [success], expected)?.cf_payment_id, "cfpay_123");
});

test("rejects a failed, pending, cancelled, or merely authorized payment", () => {
  for (const status of ["FAILED", "PENDING", "CANCELLED", "AUTHORIZED", "USER_DROPPED"]) {
    assert.equal(verifyCashfreeCapture(order, [{ ...success, payment_status: status }], expected), null, status);
  }
});

test("rejects wrong amount, currency, order, seller, and nonzero platform take", () => {
  assert.equal(verifyCashfreeCapture(order, [{ ...success, payment_amount: 498 }], expected), null);
  assert.equal(verifyCashfreeCapture(order, [{ ...success, payment_currency: "USD" }], expected), null);
  assert.equal(verifyCashfreeCapture(order, [{ ...success, order_id: "other_order" }], expected), null);
  assert.equal(verifyCashfreeCapture({ ...order, order_id: "other_order" }, [success], expected), null);
  assert.equal(verifyCashfreeCapture({ ...order, order_splits: [{ vendor_id: "other_vendor", amount: 499 }] }, [success], expected), null);
  assert.equal(verifyCashfreeCapture({ ...order, order_splits: [{ vendor_id: expected.provider_vendor_id, amount: 498 }] }, [success], expected), null);
  assert.equal(verifyCashfreeCapture(order, [success], { ...expected, platform_fee_minor: 100 }), null);
});

test("matches a webhook payment reference to the provider-confirmed transaction", () => {
  assert.equal(verifyCashfreeCapture(order, [success], expected, "different_payment"), null);
  assert.equal(verifyCashfreeCapture(order, [success], expected, "cfpay_123")?.cf_payment_id, "cfpay_123");
});

test("verifies signed raw webhook bodies and rejects altered bodies or signatures", async () => {
  const raw = '{"type":"PAYMENT_SUCCESS_WEBHOOK","data":{"order":{"order_id":"sf_testorder1"}}}';
  const timestamp = "1730000000000";
  const secret = "test-webhook-secret";
  const signature = createHmac("sha256", secret).update(timestamp + raw).digest("base64");
  assert.equal(await verifyCashfreeWebhookSignature(raw, timestamp, signature, secret), true);
  assert.equal(await verifyCashfreeWebhookSignature(raw + " ", timestamp, signature, secret), false);
  assert.equal(await verifyCashfreeWebhookSignature(raw, timestamp, "invalid", secret), false);
});

test("identical provider event deliveries have a stable idempotency key", async () => {
  const eventKey = await cashfreeEventKey("1730000000000", '{"type":"PAYMENT_SUCCESS_WEBHOOK"}');
  assert.equal(eventKey, await cashfreeEventKey("1730000000000", '{"type":"PAYMENT_SUCCESS_WEBHOOK"}'));
  assert.notEqual(eventKey, await cashfreeEventKey("1730000000000", '{"type":"PAYMENT_FAILED_WEBHOOK"}'));
});

test("issues download authorization only for active, clean, entitled paid products", () => {
  const paidClean = { productStatus: "active", pricingStatus: "paid", entitlement: true, malwareScanStatus: "clean", safetyStatus: "scanned" };
  assert.equal(canGrantDownload(paidClean), true);
  assert.equal(canGrantDownload({ ...paidClean, entitlement: false }), false);
  assert.equal(canGrantDownload({ ...paidClean, productStatus: "suspended" }), false);
  assert.equal(canGrantDownload({ ...paidClean, malwareScanStatus: "pending" }), false);
  assert.equal(canGrantDownload({ ...paidClean, safetyStatus: "quarantined" }), false);
  assert.equal(canGrantDownload({ ...paidClean, pricingStatus: "free", entitlement: false }), true);
});

test("amount conversion rejects malformed and fractional-paise values", () => {
  assert.equal(asMinorUnits("499.00"), 49900);
  assert.equal(asMinorUnits(0), null);
  assert.equal(asMinorUnits("nope"), null);
  assert.equal(asMinorUnits(1.001), null);
});
