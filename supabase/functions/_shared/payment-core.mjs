export async function verifyCashfreeWebhookSignature(rawBody, timestamp, signature, secret) {
  if (!rawBody || !timestamp || !signature || !secret) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(timestamp + rawBody));
  const expected = btoa(String.fromCharCode(...new Uint8Array(digest)));
  if (expected.length !== signature.length) return false;
  let mismatch = 0;
  for (let index = 0; index < expected.length; index++) mismatch |= expected.charCodeAt(index) ^ signature.charCodeAt(index);
  return mismatch === 0;
}

export async function cashfreeEventKey(timestamp, rawBody) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${timestamp}.${rawBody}`));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function asMinorUnits(amount) {
  const numeric = typeof amount === "number" ? amount : typeof amount === "string" && amount.trim() ? Number(amount) : NaN;
  if (!Number.isFinite(numeric) || numeric <= 0) return null;
  const minor = Math.round(numeric * 100);
  return Math.abs(numeric * 100 - minor) < 0.00001 ? minor : null;
}

export function verifyCashfreeCapture(order, payments, expected, eventPaymentId) {
  if (order.order_id !== expected.provider_order_id || order.order_status !== "PAID" || order.order_currency !== expected.currency) return null;
  if (asMinorUnits(order.order_amount) !== expected.amount_minor || expected.seller_share_minor !== expected.amount_minor || expected.platform_fee_minor !== 0) return null;
  const splits = order.order_splits ?? [];
  if (splits.length !== 1 || splits[0].vendor_id !== expected.provider_vendor_id || asMinorUnits(splits[0].amount) !== expected.seller_share_minor) return null;
  return payments.find((attempt) =>
    attempt.payment_status === "SUCCESS" &&
    attempt.order_id === expected.provider_order_id &&
    attempt.payment_currency === expected.currency &&
    asMinorUnits(attempt.payment_amount) === expected.amount_minor &&
    (eventPaymentId === undefined || String(attempt.cf_payment_id) === eventPaymentId) &&
    (expected.provider_payment_id === null || String(attempt.cf_payment_id) === expected.provider_payment_id)
  ) ?? null;
}

export function canGrantDownload({ productStatus, pricingStatus, entitlement, malwareScanStatus, safetyStatus }) {
  if (productStatus !== "active" || malwareScanStatus !== "clean" || safetyStatus !== "scanned") return false;
  if (pricingStatus === "free") return true;
  return pricingStatus === "paid" && entitlement === true;
}
