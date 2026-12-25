import { createClient, type SupabaseClient, type User } from "npm:@supabase/supabase-js@2";

// Edge Functions use validated, dynamic table access until generated DB types
// are added to this directory. Keep this broad client type in one place.
export type AdminClient = SupabaseClient<any>;

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};

export function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

export async function clientsFor(request: Request): Promise<{ user: User; admin: AdminClient } | Response> {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Use POST for this endpoint." }, 405);
  const authorization = request.headers.get("Authorization");
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Sign in is required." }, 401);
  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return json({ error: "The server-side Supabase function secrets are incomplete." }, 503);
  const auth = createClient<any>(url, anonKey, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data, error } = await auth.auth.getUser();
  if (error || !data.user) return json({ error: "Your session is invalid or expired. Sign in again." }, 401);
  const admin = createClient<any>(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  return { user: data.user, admin };
}

export function isResponse(value: unknown): value is Response {
  return value instanceof Response;
}
