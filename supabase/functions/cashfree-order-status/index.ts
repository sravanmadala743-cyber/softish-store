import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { clientsFor, isResponse, json } from "../_shared/http.ts";
import { cashfreeConfig, confirmCashfreeOrder, paymentsEnabled, type LocalPaymentOrder } from "../_shared/cashfree.ts";

Deno.serve(async (request) => {
  const context = await clientsFor(request);
  if (isResponse(context)) return context;
  if (!paymentsEnabled()) return json({ error: "Payments are not enabled for this environment." }, 503);
  try {
    const { orderId } = await request.json();
    if (typeof orderId !== "string" || !/^[0-9a-f-]{36}$/i.test(orderId)) return json({ error: "A valid order is required." }, 400);
    const { data: order, error } = await context.admin.from("payment_orders").select("*")
      .eq("id", orderId).eq("buyer_id", context.user.id).maybeSingle();
    if (error || !order) return json({ error: "Order not found." }, 404);
    if (order.status === "pending") {
      try {
        const config = cashfreeConfig();
        if (config) await confirmCashfreeOrder(context.admin, config, order as LocalPaymentOrder);
      } catch (verificationError) {
        console.error("Cashfree order status check failed", verificationError instanceof Error ? verificationError.message : "unknown error");
      }
    }
    const { data: current } = await context.admin.from("payment_orders").select("id,product_id,product_name,amount_minor,currency,status,created_at,paid_at")
      .eq("id", orderId).eq("buyer_id", context.user.id).maybeSingle();
    const { data: entitlement } = await context.admin.from("purchase_entitlements").select("id")
      .eq("order_id", orderId).eq("buyer_id", context.user.id).is("revoked_at", null).maybeSingle();
    return json({ order: current, hasDownloadAccess: Boolean(entitlement) });
  } catch {
    return json({ error: "Order status could not be checked." }, 400);
  }
});
