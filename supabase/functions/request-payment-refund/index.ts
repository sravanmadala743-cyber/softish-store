import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { clientsFor, isResponse, json } from "../_shared/http.ts";

Deno.serve(async (request) => {
  const context = await clientsFor(request);
  if (isResponse(context)) return context;
  try {
    const body = await request.json();
    const orderId = String(body.orderId ?? "");
    const reason = String(body.reason ?? "").trim();
    if (!/^[0-9a-f-]{36}$/i.test(orderId)) return json({ error: "Choose a valid order." }, 400);
    if (reason.length < 5 || reason.length > 1000) return json({ error: "Explain the refund request in 5 to 1000 characters." }, 400);
    const refundId = crypto.randomUUID();
    const { error } = await context.admin.rpc("request_cashfree_refund", {
      _refund_id: refundId,
      _order_id: orderId,
      _buyer_id: context.user.id,
      _reason: reason,
    });
    if (error) return json({ error: error.code === "23505" ? "A refund has already been requested or completed for this order." : "A refund request could not be recorded." }, error.code === "P0002" ? 404 : 409);
    return json({ refundId, status: "requested" }, 201);
  } catch {
    return json({ error: "The refund request could not be submitted." }, 400);
  }
});
