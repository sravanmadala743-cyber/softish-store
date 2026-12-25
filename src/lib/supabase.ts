import { createClient } from "@supabase/supabase-js";
import { getAppPath } from "./navigation";

const env = import.meta.env;
export const supabaseUrl = env.VITE_SUPABASE_URL?.trim() ?? "";
const publishableKey = env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ?? "";
const requiredEnvironment = [
  ["VITE_SUPABASE_URL", supabaseUrl],
  ["VITE_SUPABASE_PUBLISHABLE_KEY", publishableKey],
] as const;
export const missingSupabaseEnvironmentVariables = requiredEnvironment
  .filter(([, value]) => !value)
  .map(([name]) => name);
export const isSupabaseConfigured = Boolean(supabaseUrl && publishableKey);

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, publishableKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    })
  : null;

export type OAuthProvider = "google" | "github";
const oauthProviderNames: Record<OAuthProvider, string> = {
  google: "Google",
  github: "GitHub",
};

export async function requireEnabledOAuthProvider(provider: OAuthProvider) {
  if (!isSupabaseConfigured) throw new Error("Authentication is not configured for this Softish installation.");
  let response: Response;
  try {
    response = await fetch(`${supabaseUrl}/auth/v1/settings`, { headers: { apikey: publishableKey } });
  } catch {
    throw new Error("Softish could not verify the Supabase sign-in provider. Check your connection and try again.");
  }
  if (!response.ok) throw new Error("Softish could not verify the Supabase sign-in provider. Check your project configuration and try again.");
  const settings = await response.json() as { external?: Partial<Record<OAuthProvider, boolean>> };
  if (settings.external?.[provider] !== true) {
    throw new Error(`${oauthProviderNames[provider]} sign-in is not enabled for this Supabase project yet. The owner must enable the provider and add its OAuth credentials in Supabase Authentication settings.`);
  }
}

export function getAuthCallbackUrl(path = "auth/callback") {
  return new URL(getAppPath(path), window.location.origin).toString();
}
