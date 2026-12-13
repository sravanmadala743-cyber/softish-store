import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { clientsFor, isResponse, json } from "../_shared/http.ts";
import { cashfreeConfig, cashfreeRequest } from "../_shared/cashfree.ts";

Deno.serve(async (request) => {
  const context = await clientsFor(request);
  if (isResponse(context)) return context;
  try {
    const body = await request.json();
    const refundId = String(body.refundId ?? "");
    const action = String(body.action ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(refundId) || !["process", "reject"].includes(action)) return json({ error: "Choose a valid refund request and action." }, 400);

    const { data: refund, error: refundError } = await context.admin.from("payment_refunds").select("*").eq("id", refundId).maybeSingle();
    if (refundError || !refund) return json({ error: "Refund request not found." }, 404);
    if (refund.publisher_id !== context.user.id) return json({ error: "Only the publisher on this order can respond to its refund request." }, 403);
    if (action === "reject") {
      const { data: updated, error } = await context.admin.from("payment_refunds").update({ status: "rejected" })
        .eq("id", refundId).eq("status", "requested").select("id").maybeSingle();
      if (error || !updated) return json({ error: "Only a new refund request can be rejected." }, 409);
      await context.admin.from("payment_audit_logs").insert({ order_id: refund.order_id, actor_id: context.user.id, action: "refund_request_rejected", details: { refund_id: refundId } });
      return json({ refundId, status: "rejected" });
    }

    if (!["requested", "pending"].includes(refund.status)) return json({ error: "This refund request is no longer open." }, 409);
    const { data: order, error: orderError } = await context.admin.from("payment_orders").select("*").eq("id", refund.order_id).maybeSingle();
    if (orderError || !order || order.publisher_id !== context.user.id) return json({ error: "The order could not be verified." }, 404);
    if (refund.amount_minor !== order.amount_minor || !["paid", "partially_refunded"].includes(order.status)) return json({ error: "Only the full amount of a verified captured order can be refunded." }, 409);
    const config = cashfreeConfig();
    if (!config) return json({ error: "Cashfree refund processing is not configured." }, 503);

    const stableRefundId = `sf_${refundId.replaceAll("-", "")}`;
    const { error: reserveError } = await context.admin.from("payment_refunds").update({ status: "pending" })
      .eq("id", refundId).in("status", ["requested", "pending"]);
    if (reserveError) return json({ error: "The refund request could not be reserved for processing." }, 500);
    await context.admin.from("payment_audit_logs").insert({ order_id: order.id, actor_id: context.user.id, action: "refund_provider_request_started", details: { refund_id: refundId, provider: "cashfree" } });

    try {
      const amount = Number((Number(refund.amount_minor) / 100).toFixed(2));
      const response = await cashfreeRequest<{ cf_refund_id?: string; refund_id?: string; refund_status?: string }>(
        config,
        `/orders/${encodeURIComponent(order.provider_order_id)}/refunds`,
        {
          method: "POST",
          body: JSON.stringify({
            refund_id: stableRefundId,
            refund_amount: amount,
            refund_note: String(refund.reason).slice(0, 100),
            refund_splits: [{ vendor_id: order.provider_vendor_id, amount }],
          }),
        },
        refundId,
      );
      const providerStatus = String(response.refund_status ?? "PENDING").toUpperCase();
      const status = providerStatus === "SUCCESS" ? "processed" : ["FAILED", "REJECTED", "CANCELLED"].includes(providerStatus) ? "failed" : "pending";
      const { error: updateError } = await context.admin.from("payment_refunds").update({
        status, provider_refund_id: response.cf_refund_id ?? response.refund_id ?? stableRefundId,
        processed_at: status === "processed" ? new Date().toISOString() : null,
      }).eq("id", refundId);
      if (updateError) throw new Error("Refund status could not be saved.");
      if (status === "processed") {
        await context.admin.from("payment_orders").update({ status: "refunded" }).eq("id", order.id);
        await context.admin.from("purchase_entitlements").update({ revoked_at: new Date().toISOString(), revocation_reason: "Payment refunded by publisher through Cashfree" }).eq("order_id", order.id);
      }
      await context.admin.from("payment_audit_logs").insert({ order_id: order.id, actor_id: context.user.id, action: "refund_provider_status", details: { refund_id: refundId, status, provider_status: providerStatus } });
      return json({ refundId, status });
    } catch (providerError) {
      // A timeout can happen after Cashfree accepted the request. Keep the same idempotency key and pending state.
      console.error("Cashfree refund request failed", providerError instanceof Error ? providerError.message : "unknown error");
      return json({ error: "Cashfree did not confirm the refund request. The request remains pending; retrying will use the same provider reference." }, 502);
    }
  } catch {
    return json({ error: "The refund response could not be submitted." }, 400);
  }
});
