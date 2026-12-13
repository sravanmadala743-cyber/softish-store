import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { easySplitSetupEnabled, paymentsEnabled } from "../_shared/cashfree.ts";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};

Deno.serve((request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (request.method !== "POST") return new Response(JSON.stringify({ error: "Use POST." }), { status: 405, headers });
  return new Response(JSON.stringify({
    vendorOnboardingEnabled: easySplitSetupEnabled(),
    checkoutEnabled: paymentsEnabled(),
  }), { headers });
});
