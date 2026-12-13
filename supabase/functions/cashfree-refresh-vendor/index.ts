import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { clientsFor, isResponse, json } from "../_shared/http.ts";
import { cashfreeConfig, cashfreeRequest, easySplitSetupEnabled } from "../_shared/cashfree.ts";

Deno.serve(async (request) => {
  const context = await clientsFor(request);
  if (isResponse(context)) return context;
  if (!easySplitSetupEnabled()) return json({ error: "Cashfree Easy Split is not configured." }, 503);
  const { data: connection, error } = await context.admin.from("publisher_payment_connections")
    .select("vendor_id").eq("user_id", context.user.id).maybeSingle();
  if (error) return json({ error: "Seller connection could not be loaded." }, 500);
  if (!connection) return json({ error: "No Cashfree seller connection exists." }, 404);
  try {
    const config = cashfreeConfig();
    if (!config) return json({ error: "Cashfree configuration is incomplete." }, 503);
    const vendor = await cashfreeRequest<{ vendor_id?: string; status?: string }>(config, `/easy-split/vendors/${encodeURIComponent(connection.vendor_id)}`);
    if (vendor.vendor_id !== connection.vendor_id || !vendor.status) return json({ error: "Cashfree returned an incomplete vendor status." }, 502);
    const status = vendor.status === "ACTIVE" ? "connected" : vendor.status === "BLOCKED" || vendor.status === "DELETED" ? "connection_error" : "pending";
    const { error: updateError } = await context.admin.from("publisher_payment_connections").update({
      status, provider_status: vendor.status, last_checked_at: new Date().toISOString(),
      last_error_code: status === "connection_error" ? vendor.status : null,
    }).eq("user_id", context.user.id).eq("vendor_id", connection.vendor_id);
    if (updateError) return json({ error: "The Cashfree status was checked but could not be saved." }, 500);
    return json({ status, providerStatus: vendor.status });
  } catch (refreshError) {
    return json({ error: refreshError instanceof Error ? refreshError.message : "Cashfree status could not be checked." }, 502);
  }
});
