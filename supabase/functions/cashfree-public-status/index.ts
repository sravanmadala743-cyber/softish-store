import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};

Deno.serve((request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (request.method !== "POST") return new Response(JSON.stringify({ error: "Use POST." }), { status: 405, headers });
  return new Response(JSON.stringify({
    vendorOnboardingEnabled: false,
    checkoutEnabled: false,
    sellerOwnedConnectionSupported: false,
    connectionMethod: "Cashfree Partner Platform OAuth",
    reason: "Cashfree documents a Partner OAuth flow, but Softish is not registered or approved as a software partner and has no partner credentials or configured webhook. Seller account eligibility also requires Cashfree confirmation.",
  }), { headers });
});
