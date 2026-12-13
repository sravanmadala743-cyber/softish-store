import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { clientsFor, isResponse, json } from "../_shared/http.ts";

Deno.serve(async (request) => {
  const context = await clientsFor(request);
  if (isResponse(context)) return context;
  const { error } = await context.admin.from("publisher_payment_connections").update({ status: "disabled", last_error_code: null })
    .eq("user_id", context.user.id);
  if (error) return json({ error: "The payment connection could not be disabled." }, 500);
  await context.admin.from("payment_audit_logs").insert({ actor_id: context.user.id, action: "seller_payment_connection_disabled", details: { provider: "cashfree" } });
  return json({ status: "disabled" });
});
