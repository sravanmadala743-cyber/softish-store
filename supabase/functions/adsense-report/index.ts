import { createClient } from "npm:@supabase/supabase-js@2";

const accountPattern = /^accounts\/pub-\d{16}$/;
const allowedOrigins = new Set([
  "https://softish.store",
  "https://www.softish.store",
  "https://sravanmadala743-cyber.github.io",
  "http://localhost:5173",
]);

function json(body: unknown, status = 200, origin?: string) {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "private, no-store",
    "Vary": "Origin",
  });
  if (origin && allowedOrigins.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Headers", "authorization, apikey, x-client-info, content-type");
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  }
  return new Response(JSON.stringify(body), { status, headers });
}

Deno.serve(async (request) => {
  const origin = request.headers.get("Origin") ?? undefined;
  if (origin && !allowedOrigins.has(origin)) return json({ error: "This origin is not allowed." }, 403);
  if (request.method === "OPTIONS") return new Response("ok", { status: 200, headers: {
    "Access-Control-Allow-Origin": origin ?? "https://softish.store",
    "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  } });
  if (request.method !== "POST") return json({ error: "Use POST for this endpoint." }, 405, origin);

  const token = request.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Sign in is required." }, 401, origin);
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const publishableKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  if (!supabaseUrl || !publishableKey) return json({ error: "The server-side Supabase project configuration is incomplete." }, 503, origin);
  const userClient = createClient(supabaseUrl, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser(token);
  if (authError || !authData.user) return json({ error: "Your session is invalid or expired. Sign in again." }, 401, origin);
  const { data: role, error: roleError } = await userClient.from("admin_roles")
    .select("role").eq("user_id", authData.user.id).maybeSingle();
  if (roleError || role?.role !== "admin") return json({ error: "Administrator access is required." }, 403, origin);

  const clientId = Deno.env.get("ADSENSE_OAUTH_CLIENT_ID");
  const clientSecret = Deno.env.get("ADSENSE_OAUTH_CLIENT_SECRET");
  const refreshToken = Deno.env.get("ADSENSE_OAUTH_REFRESH_TOKEN");
  const account = Deno.env.get("ADSENSE_ACCOUNT_NAME");
  if (!clientId || !clientSecret || !refreshToken || !accountPattern.test(account ?? "")) {
    return json({ error: "AdSense reporting is not configured. Add the approved account's read-only OAuth secrets in Supabase Edge Function secrets." }, 503, origin);
  }

  try {
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: "refresh_token" }),
      signal: AbortSignal.timeout(12000),
    });
    if (!tokenResponse.ok) return json({ error: "Google reporting authorization failed. Check the server-side OAuth credentials." }, 502, origin);
    const tokenPayload: unknown = await tokenResponse.json();
    if (!tokenPayload || typeof tokenPayload !== "object" || !("access_token" in tokenPayload) || typeof tokenPayload.access_token !== "string") {
      return json({ error: "Google did not return a usable reporting token." }, 502, origin);
    }

    const url = new URL(`https://adsense.googleapis.com/v2/${account}/reports:generate`);
    url.searchParams.set("dateRange", "LAST_30_DAYS");
    url.searchParams.set("metrics", "ESTIMATED_EARNINGS");
    url.searchParams.append("metrics", "IMPRESSIONS");
    url.searchParams.append("metrics", "CLICKS");
    url.searchParams.set("limit", "1");
    const reportResponse = await fetch(url, {
      headers: { Authorization: `Bearer ${tokenPayload.access_token}` },
      signal: AbortSignal.timeout(12000),
    });
    if (!reportResponse.ok) return json({ error: "Google could not generate the AdSense report. Check API access and account permissions." }, 502, origin);
    const reportPayload: unknown = await reportResponse.json();
    if (!reportPayload || typeof reportPayload !== "object") return json({ error: "Google returned an invalid report." }, 502, origin);

    const report = reportPayload as {
      headers?: Array<{ name?: string; currencyCode?: string }>;
      totals?: { cells?: Array<{ value?: string }> };
    };
    const headers = report.headers ?? [];
    const cells = report.totals?.cells ?? [];
    const indexFor = (name: string) => headers.findIndex((header) => header.name === name);
    const valueFor = (name: string) => {
      const index = indexFor(name);
      return index >= 0 ? cells[index]?.value ?? "0" : null;
    };
    const earnings = valueFor("ESTIMATED_EARNINGS");
    const impressions = Number(valueFor("IMPRESSIONS"));
    const clicks = Number(valueFor("CLICKS"));
    if (earnings === null || !Number.isFinite(impressions) || !Number.isFinite(clicks)) {
      return json({ error: "The AdSense report did not contain the requested metrics." }, 502, origin);
    }
    const currency = headers.find((header) => header.name === "ESTIMATED_EARNINGS")?.currencyCode ?? null;
    return json({ range: "Last 30 days", estimatedEarnings: earnings, impressions, clicks, currency }, 200, origin);
  } catch {
    return json({ error: "The AdSense reporting service could not be reached." }, 502, origin);
  }
});

