import { useEffect, useMemo, useState, type PropsWithChildren } from "react";
import type { AuthError, Session } from "@supabase/supabase-js";
import { isSupabaseConfigured, requireEnabledOAuthProvider, supabase, type OAuthProvider } from "../lib/supabase";
import { safeInAppReturnTo } from "../lib/navigation";
import { AuthContext, type AuthContextValue } from "./authContext";

function fail(error: AuthError | null) {
  if (error) throw error;
}

export function AuthProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(!isSupabaseConfigured);

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    void supabase.auth.getSession().then(({ data, error }) => {
      if (error) console.error("Unable to restore the Softish session", error.message);
      if (active) {
        setSession(data.session);
        setReady(true);
      }
    });
    const { data: subscription } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setReady(true);
    });
    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
  }, []);

  const value = useMemo<AuthContextValue>(() => ({
    configured: isSupabaseConfigured,
    ready,
    user: session?.user ?? null,
    session,
    async signIn(email, password) {
      if (!supabase) throw new Error("Authentication is not configured. Add the Supabase project URL and publishable key.");
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      fail(error);
    },
    async signUp(email, password, publisherName) {
      if (!supabase) throw new Error("Authentication is not configured. Add the Supabase project URL and publishable key.");
      const { error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: `${window.location.origin}${import.meta.env.BASE_URL}auth/callback`,
          data: { publisher_name: publisherName.trim() },
        },
      });
      fail(error);
    },
    async signInWithOAuth(provider: OAuthProvider, returnTo = "/") {
      if (!supabase) throw new Error("Authentication is not configured. Add the Supabase project URL and publishable key.");
      await requireEnabledOAuthProvider(provider);
      sessionStorage.setItem("softish:return-to", safeInAppReturnTo(returnTo));
      const { error } = await supabase.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo: `${window.location.origin}${import.meta.env.BASE_URL}auth/callback`,
          ...(provider === "azure" ? { scopes: "email" } : {}),
        },
      });
      fail(error);
    },
    async requestPasswordReset(email) {
      if (!supabase) throw new Error("Authentication is not configured. Add the Supabase project URL and publishable key.");
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}${import.meta.env.BASE_URL}auth/reset`,
      });
      fail(error);
    },
    async updatePassword(password) {
      if (!supabase) throw new Error("Authentication is not configured. Add the Supabase project URL and publishable key.");
      const { error } = await supabase.auth.updateUser({ password });
      fail(error);
    },
    async signOut() {
      if (!supabase) return;
      const { error } = await supabase.auth.signOut();
      fail(error);
    },
  }), [ready, session]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
