import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { clientsFor, isResponse, json } from "../_shared/http.ts";
import { cashfreeConfig, cashfreeRequest, paymentsEnabled } from "../_shared/cashfree.ts";

Deno.serve(async (request) => {
  const context = await clientsFor(request);
  if (isResponse(context)) return context;
  if (!paymentsEnabled()) return json({ error: "Secure payments are not enabled. Cashfree approval and server configuration are still required." }, 503);
  try {
    const body = await request.json();
    const productId = String(body.productId ?? "");
    const phone = String(body.phone ?? "").replace(/\D/g, "");
    if (!/^[0-9a-f-]{36}$/i.test(productId)) return json({ error: "Choose a valid product." }, 400);
    if (phone.length < 8 || phone.length > 12) return json({ error: "Enter a valid phone number for the payment provider." }, 400);
    const { data: product, error: productError } = await context.admin.from("products")
      .select("id,owner_id,name,status,pricing_status,price_amount_minor,pricing_currency,submission_id")
      .eq("id", productId).maybeSingle();
    if (productError || !product || product.status !== "active") return json({ error: "This listing is not available for purchase." }, 404);
    if (product.owner_id === context.user.id) return json({ error: "You cannot purchase your own listing." }, 403);
    if (product.pricing_status !== "paid" || !Number.isSafeInteger(Number(product.price_amount_minor)) || Number(product.price_amount_minor) < 100) {
      return json({ error: "This product does not have an active paid price." }, 409);
    }
    const { data: connection, error: connectionError } = await context.admin.from("publisher_payment_connections")
      .select("vendor_id,status,provider_status").eq("user_id", product.owner_id).maybeSingle();
    if (connectionError || !connection || connection.status !== "connected" || connection.provider_status !== "ACTIVE") {
      return json({ error: "The publisher's payment connection needs attention. This product cannot accept a payment right now." }, 409);
    }
    const { data: files, error: fileError } = await context.admin.from("submission_files")
      .select("id").eq("submission_id", product.submission_id).eq("file_kind", "distribution")
      .eq("malware_scan_status", "clean").eq("safety_status", "scanned").limit(1);
    if (fileError || !files?.length) return json({ error: "The verified product files are not currently available." }, 409);

    const config = cashfreeConfig();
    if (!config) return json({ error: "Payment provider configuration is incomplete." }, 503);
    const orderUuid = crypto.randomUUID();
    const providerOrderId = `sf_${orderUuid.replaceAll("-", "")}`;
    const amountMinor = Number(product.price_amount_minor);
    const { error: insertError } = await context.admin.from("payment_orders").insert({
      id: orderUuid, buyer_id: context.user.id, publisher_id: product.owner_id, product_id: product.id,
      product_name: product.name, amount_minor: amountMinor, seller_share_minor: amountMinor,
      platform_fee_minor: 0, currency: product.pricing_currency, provider_order_id: providerOrderId,
      provider_vendor_id: connection.vendor_id, status: "pending",
    });
    if (insertError) return json({ error: "A secure order could not be created. Please try again." }, 500);

    try {
      const vendor = await cashfreeRequest<{ vendor_id?: string; status?: string }>(config, `/easy-split/vendors/${encodeURIComponent(connection.vendor_id)}`);
      if (vendor.vendor_id !== connection.vendor_id || vendor.status !== "ACTIVE") {
        await context.admin.from("publisher_payment_connections").update({
          status: vendor.status === "BLOCKED" || vendor.status === "DELETED" ? "connection_error" : "pending",
          provider_status: vendor.status ?? "UNKNOWN", last_checked_at: new Date().toISOString(),
        }).eq("user_id", product.owner_id);
        await context.admin.from("payment_orders").update({ status: "failed" }).eq("id", orderUuid);
        return json({ error: "The publisher's Cashfree account is not currently cleared to receive payments." }, 409);
      }
      const amount = Number((amountMinor / 100).toFixed(2));
      const cashfreeOrder = await cashfreeRequest<{ order_id?: string; payment_session_id?: string }>(config, "/orders", {
        method: "POST",
        body: JSON.stringify({
          order_id: providerOrderId,
          order_amount: amount,
          order_currency: "INR",
          customer_details: {
            customer_id: context.user.id.replaceAll("-", "").slice(0, 32),
            customer_email: context.user.email ?? "",
            customer_phone: phone,
            customer_name: String(context.user.user_metadata?.full_name ?? context.user.user_metadata?.name ?? "Softish customer").slice(0, 100),
          },
          order_meta: { return_url: `${config.publicUrl}/payment/return?order_id=${encodeURIComponent(orderUuid)}` },
          order_note: `Softish product ${product.id}`,
          order_splits: [{ vendor_id: connection.vendor_id, amount }],
        }),
      }, orderUuid);
      if (cashfreeOrder.order_id !== providerOrderId || !cashfreeOrder.payment_session_id) throw new Error("Cashfree did not return a valid payment session.");
      await context.admin.from("payment_attempts").insert({ order_id: orderUuid, status: "pending", amount_minor: amountMinor, currency: "INR" });
      await context.admin.from("payment_audit_logs").insert({ order_id: orderUuid, actor_id: context.user.id, action: "checkout_created", details: { provider: "cashfree", environment: config.environment } });
      return json({ orderId: orderUuid, paymentSessionId: cashfreeOrder.payment_session_id, environment: config.environment });
    } catch (providerError) {
      await context.admin.from("payment_orders").update({ status: "failed" }).eq("id", orderUuid);
      await context.admin.from("payment_audit_logs").insert({ order_id: orderUuid, actor_id: context.user.id, action: "checkout_failed", details: { reason: providerError instanceof Error ? providerError.message.slice(0, 120) : "provider_error" } });
      return json({ error: "Cashfree could not start checkout. No payment has been taken; try again later." }, 502);
    }
  } catch {
    return json({ error: "Checkout could not be started." }, 400);
  }
});
