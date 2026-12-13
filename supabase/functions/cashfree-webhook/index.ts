import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { cashfreeConfig, confirmCashfreeOrder, verifyCashfreeWebhookSignature, type LocalPaymentOrder } from "../_shared/cashfree.ts";
import { cashfreeEventKey } from "../_shared/payment-core.mjs";

const headers = { "Content-Type": "application/json; charset=utf-8" };
function response(body: unknown, status = 200) { return new Response(JSON.stringify(body), { status, headers }); }
Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: { ...headers, "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS" } });
  if (request.method !== "POST") return response({ error: "Use POST." }, 405);
  const config = cashfreeConfig();
  const webhookSecret = Deno.env.get("CASHFREE_WEBHOOK_SECRET")?.trim() || config?.clientSecret;
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!config || !webhookSecret || !url || !serviceKey) return response({ error: "Payment webhook is not configured." }, 503);
  const rawBody = await request.text();
  if (rawBody.length > 128_000) return response({ error: "Webhook body is too large." }, 413);
  const timestamp = request.headers.get("x-webhook-timestamp") ?? "";
  const signature = request.headers.get("x-webhook-signature") ?? "";
  if (!await verifyCashfreeWebhookSignature(rawBody, timestamp, signature, webhookSecret)) return response({ error: "Invalid webhook signature." }, 401);
  let payload: Record<string, unknown>;
  try { payload = JSON.parse(rawBody) as Record<string, unknown>; } catch { return response({ error: "Invalid webhook payload." }, 400); }
  const data = payload.data as Record<string, unknown> | undefined;
  const providerOrder = data?.order as Record<string, unknown> | undefined;
  const providerRefund = data?.refund as Record<string, unknown> | undefined;
  const providerPayment = data?.payment as Record<string, unknown> | undefined;
  const providerOrderId = typeof providerOrder?.order_id === "string"
    ? providerOrder.order_id
    : typeof providerRefund?.order_id === "string" ? providerRefund.order_id : "";
  const providerPaymentId = providerPayment?.cf_payment_id == null ? null : String(providerPayment.cf_payment_id);
  const eventType = typeof payload.type === "string" ? payload.type : "UNKNOWN";
  const eventKey = await cashfreeEventKey(timestamp, rawBody);
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: order } = await admin.from("payment_orders").select("*").eq("provider_order_id", providerOrderId).maybeSingle();
  const { error: eventError } = await admin.from("payment_events").upsert({
    event_key: eventKey, event_type: eventType, order_id: order?.id ?? null,
    provider_order_id: providerOrderId || null, provider_payment_id: providerPaymentId, signature_verified: true,
  }, { onConflict: "event_key", ignoreDuplicates: true });
  if (eventError) return response({ error: "The verified notification could not be recorded." }, 500);
  if (!order) return response({ received: true });

  try {
    if (providerPaymentId && String(providerPayment?.payment_status ?? "") !== "SUCCESS") {
      const paymentStatus = String(providerPayment?.payment_status ?? "").toUpperCase();
      const attemptStatus = paymentStatus === "FAILED" ? "failed" : paymentStatus === "CANCELLED" ? "cancelled" : paymentStatus === "USER_DROPPED" ? "user_dropped" : paymentStatus === "AUTHORIZED" ? "authorized" : "pending";
      await admin.from("payment_attempts").upsert({
        order_id: order.id, provider_payment_id: providerPaymentId, status: attemptStatus,
        amount_minor: Math.round(Number(providerPayment?.payment_amount ?? 0) * 100),
        currency: String(providerPayment?.payment_currency ?? ""),
        method: typeof providerPayment?.payment_group === "string" ? providerPayment.payment_group : null,
      }, { onConflict: "provider_payment_id" });
    }
    if (String(providerPayment?.payment_status ?? "") === "SUCCESS") {
      const verified = await confirmCashfreeOrder(admin, config, order as LocalPaymentOrder, providerPaymentId ?? undefined);
      if (!verified) return response({ received: true, verified: false }, 202);
    }
    if (eventType.toLowerCase().includes("refund")) {
      const refund = providerRefund;
      const refundId = refund?.cf_refund_id == null ? null : String(refund.cf_refund_id);
      const localRefundReference = typeof refund?.refund_id === "string" ? refund.refund_id : "";
      const refundMatch = localRefundReference.match(/^sf_([0-9a-f]{32})$/i);
      const localRefundId = refundMatch
        ? `${refundMatch[1].slice(0, 8)}-${refundMatch[1].slice(8, 12)}-${refundMatch[1].slice(12, 16)}-${refundMatch[1].slice(16, 20)}-${refundMatch[1].slice(20)}`
        : "";
      const { data: localRefund } = localRefundId
        ? await admin.from("payment_refunds").select("*").eq("id", localRefundId).eq("order_id", order.id).maybeSingle()
        : refundId ? await admin.from("payment_refunds").select("*").eq("provider_refund_id", refundId).eq("order_id", order.id).maybeSingle() : { data: null };
      const providerStatus = String(refund?.refund_status ?? "").toUpperCase();
      const refundAmountMinor = Math.round(Number(refund?.refund_amount ?? 0) * 100);
      if (localRefund && refundAmountMinor === Number(localRefund.amount_minor) && Number(localRefund.amount_minor) === Number(order.amount_minor)) {
        const status = providerStatus === "SUCCESS" ? "processed" : ["FAILED", "REJECTED", "CANCELLED"].includes(providerStatus) ? "failed" : "pending";
        const { error: refundUpdateError } = await admin.from("payment_refunds").update({
          status, provider_refund_id: refundId ?? localRefund.provider_refund_id,
          processed_at: status === "processed" ? new Date().toISOString() : null,
        }).eq("id", localRefund.id);
        if (refundUpdateError) throw new Error("Verified refund status could not be recorded.");
        if (status === "processed") {
          await admin.from("payment_orders").update({ status: "refunded" }).eq("id", order.id);
          await admin.from("purchase_entitlements").update({ revoked_at: new Date().toISOString(), revocation_reason: "Payment refunded by publisher through Cashfree" }).eq("order_id", order.id);
        }
      } else {
        await admin.from("payment_audit_logs").insert({ order_id: order.id, action: "unmatched_or_mismatched_refund_event", details: { provider_status: providerStatus, amount_minor: refundAmountMinor } });
      }
    }
    await admin.from("payment_audit_logs").insert({ order_id: order.id, action: "provider_webhook_received", details: { event_type: eventType, signature_verified: true } });
    return response({ received: true });
  } catch (error) {
    console.error("Cashfree webhook verification failed", error instanceof Error ? error.message : "unknown error");
    return response({ error: "Payment notification could not be reconciled." }, 500);
  }
});
