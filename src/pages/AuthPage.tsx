import { useEffect, useState, type FormEvent } from "react";
import { KeyRound, Mail, ShieldCheck } from "lucide-react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../state/authContext";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { safeInAppReturnTo } from "../lib/navigation";

type Mode = "signin" | "signup" | "reset";

function GoogleMark() {
  return <svg aria-hidden="true" viewBox="0 0 18 18" width="18" height="18"><path fill="#4285F4" d="M17.64 9.2c0-.63-.06-1.24-.16-1.82H9v3.44h4.84a4.14 4.14 0 0 1-1.8 2.72v2.23h2.91c1.7-1.57 2.69-3.88 2.69-6.57Z"/><path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.23l-2.92-2.23c-.81.54-1.84.86-3.04.86-2.35 0-4.34-1.59-5.05-3.73H.94v2.3A9 9 0 0 0 9 18Z"/><path fill="#FBBC05" d="M3.95 10.67A5.42 5.42 0 0 1 3.67 9c0-.58.1-1.14.28-1.67v-2.3H.94A9 9 0 0 0 .0 9c0 1.45.35 2.82.94 4.03l3.01-2.36Z"/><path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.43 1.35L15 2.36A8.62 8.62 0 0 0 9 0 9 9 0 0 0 .94 5.03l3.01 2.3C4.66 5.17 6.65 3.58 9 3.58Z"/></svg>;
}

function MicrosoftMark() {
  return <svg aria-hidden="true" viewBox="0 0 18 18" width="18" height="18"><path fill="#F25022" d="M1 1h7.2v7.2H1z"/><path fill="#7FBA00" d="M9.8 1H17v7.2H9.8z"/><path fill="#00A4EF" d="M1 9.8h7.2V17H1z"/><path fill="#FFB900" d="M9.8 9.8H17V17H9.8z"/></svg>;
}

function GitHubMark() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M12 .9a11.1 11.1 0 0 0-3.51 21.63c.55.1.76-.24.76-.53v-2.04c-3.1.68-3.76-1.32-3.76-1.32-.5-1.3-1.24-1.65-1.24-1.65-1.02-.7.08-.69.08-.69 1.13.08 1.73 1.16 1.73 1.16 1 1.71 2.62 1.22 3.26.93.1-.72.39-1.22.71-1.5-2.47-.28-5.07-1.24-5.07-5.5 0-1.22.44-2.22 1.16-3-.12-.28-.5-1.43.11-2.97 0 0 .95-.3 3.05 1.15a10.6 10.6 0 0 1 5.55 0c2.1-1.45 3.05-1.15 3.05-1.15.61 1.54.23 2.69.11 2.97.72.78 1.16 1.78 1.16 3 0 4.27-2.6 5.22-5.08 5.5.4.35.76 1.02.76 2.06V22c0 .3.2.64.77.53A11.1 11.1 0 0 0 12 .9Z"/></svg>;
}

function friendlyError(error: unknown) {
  if (!(error instanceof Error)) return "We could not complete that request. Please try again.";
  if (/provider.*(not enabled|not found|unsupported)/i.test(error.message)) return "This sign-in provider is not configured in Supabase yet. An administrator must enable it before it can be used.";
  if (/invalid login credentials/i.test(error.message)) return "The email or password is incorrect.";
  if (/email not confirmed/i.test(error.message)) return "Please verify your email using the link we sent before signing in.";
  if (/password should be at least/i.test(error.message)) return "Use a longer password. Supabase currently requires at least 6 characters.";
  return error.message;
}

export function AuthPage() {
  const { configured, signIn, signUp, signInWithOAuth, requestPasswordReset } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const mode = (params.get("mode") === "signup" ? "signup" : params.get("mode") === "reset" ? "reset" : "signin") as Mode;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [publisherName, setPublisherName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useDocumentTitle(mode === "signup" ? "Create your account" : mode === "reset" ? "Reset your password" : "Sign in");
  const returnToFromLocation = (location.state as { from?: { pathname?: string; search?: string } } | null)?.from;
  const returnTo = safeInAppReturnTo(`${returnToFromLocation?.pathname ?? params.get("returnTo") ?? "/"}${returnToFromLocation?.search ?? ""}`);

  const setMode = (next: Mode) => {
    setError(""); setNotice("");
    setParams(next === "signin" ? {} : { mode: next }, { replace: true });
  };

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setNotice(""); setBusy(true);
    try {
      if (mode === "reset") {
        await requestPasswordReset(email);
        setNotice("If an account exists for that address, a password reset link is on its way.");
      } else if (mode === "signup") {
        await signUp(email, password, publisherName);
        setNotice("Check your email for a verification link. You can sign in after verifying your address.");
      } else {
        await signIn(email, password);
        navigate(returnTo, { replace: true });
      }
    } catch (reason) {
      setError(friendlyError(reason));
    } finally {
      setBusy(false);
    }
  }

  async function handleOAuth(provider: "google" | "azure" | "github") {
    setError(""); setBusy(true);
    try { await signInWithOAuth(provider, returnTo); }
    catch (reason) { setError(friendlyError(reason)); setBusy(false); }
  }

  return (
    <main className="auth-screen">
      <section className="auth-panel" aria-labelledby="auth-title">
        <Link className="brand auth-brand" to="/auth" aria-label="Softish Store"><span className="brand-symbol" aria-hidden="true"><i /><i /><i /></span><span>softish<span className="brand-store">store</span></span></Link>
        <span className="eyebrow eyebrow--rule">Everything digital. One destination.</span>
        <h1 id="auth-title">{mode === "signup" ? "Make room for discovery." : mode === "reset" ? "Get back to your account." : "A better place to find digital things."}</h1>
        <p className="auth-intro">Sign in to explore the marketplace, save products and publish software for review.</p>

        {!configured ? <div className="integration-message" role="alert"><strong>Authentication is not configured.</strong><p>Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> to a local <code>.env</code>, or set the corresponding GitHub Actions repository variables for deployment. No account flow can run until a Supabase project is connected.</p></div> : <>
          {mode !== "reset" && <div className="auth-providers" aria-label="Sign in options">
            <button type="button" className="auth-provider" onClick={() => void handleOAuth("google")} disabled={busy}><GoogleMark /> Continue with Google</button>
            <button type="button" className="auth-provider" onClick={() => void handleOAuth("azure")} disabled={busy}><MicrosoftMark /> Continue with Microsoft</button>
            <button type="button" className="auth-provider" onClick={() => void handleOAuth("github")} disabled={busy}><GitHubMark /> Continue with GitHub</button>
          </div>}
          {mode !== "reset" && <div className="auth-divider"><span />or use email<span /></div>}
          <form className="auth-form" onSubmit={(event) => void handleSubmit(event)}>
            {mode === "signup" && <label>Publisher or display name<input required value={publisherName} onChange={(event) => setPublisherName(event.target.value)} autoComplete="organization" /></label>}
            <label>Email address<input required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
            {mode !== "reset" && <label>Password<input required type="password" minLength={6} autoComplete={mode === "signup" ? "new-password" : "current-password"} value={password} onChange={(event) => setPassword(event.target.value)} /></label>}
            {error && <p className="form-alert form-alert--error" role="alert">{error}</p>}
            {notice && <p className="form-alert form-alert--success" role="status">{notice}</p>}
            <button className="button button--primary auth-submit" type="submit" disabled={busy}>{busy ? "Please wait…" : mode === "signup" ? "Create account" : mode === "reset" ? "Send reset link" : "Sign in with email"}<Mail size={16} /></button>
          </form>
          <div className="auth-switches">
            {mode === "signin" && <><button type="button" onClick={() => setMode("reset")}>Forgot password?</button><span>New to Softish? <button type="button" onClick={() => setMode("signup")}>Create an account</button></span></>}
            {mode === "signup" && <span>Already have an account? <button type="button" onClick={() => setMode("signin")}>Sign in</button></span>}
            {mode === "reset" && <button type="button" onClick={() => setMode("signin")}>Back to sign in</button>}
          </div>
          <p className="auth-trust"><ShieldCheck size={14} /> Your session is managed by Supabase Auth. Softish never asks for a provider password.</p>
        </>}
        <p className="auth-legal">By continuing, you agree to Softish's <Link to="/terms">terms</Link> and <Link to="/privacy">privacy notice</Link>.</p>
      </section>
      <aside className="auth-aside" aria-hidden="true"><div className="auth-aside__mark">S<span>/</span></div><div className="auth-aside__line" /><p>Independent software.<br /><em>Carefully considered.</em></p><small>SOFTISH STORE&nbsp; / &nbsp;{mode === "signup" ? "JOIN" : "ACCESS"}</small></aside>
    </main>
  );
}

export function AuthCallbackPage() {
  const { configured, ready, user } = useAuth();
  const navigate = useNavigate();
  const [message] = useState(() => new URLSearchParams(window.location.search).get("error_description") ?? "");
  useDocumentTitle("Completing sign in");
  useEffect(() => {
    if (!configured || !ready || !user) return;
    const next = safeInAppReturnTo(sessionStorage.getItem("softish:return-to"));
    sessionStorage.removeItem("softish:return-to");
    navigate(next, { replace: true });
  }, [configured, ready, user, navigate]);
  return <main className="auth-screen auth-screen--callback"><section className="auth-panel"><Link className="brand auth-brand" to="/auth"><span className="brand-symbol" aria-hidden="true"><i /><i /><i /></span><span>softish<span className="brand-store">store</span></span></Link><span className="eyebrow eyebrow--rule">Account verification</span><h1>{message ? "Sign in could not be completed." : "Finishing up."}</h1><p className="auth-intro">{!configured ? "Supabase Auth is not configured for this deployment." : message || (ready ? "If you followed an email verification link, your address is now confirmed. Sign in to continue." : "Confirming your secure session with Supabase Auth…")}</p>{ready && !user && <Link className="button button--primary" to="/auth">Continue to sign in</Link>}</section></main>;
}

export function PasswordUpdatePage() {
  const { configured, ready, user, updatePassword } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  useDocumentTitle("Choose a new password");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    try { await updatePassword(password); setNotice("Your password has been updated."); setTimeout(() => navigate("/", { replace: true }), 900); }
    catch (reason) { setError(friendlyError(reason)); }
    finally { setBusy(false); }
  }
  return <main className="auth-screen auth-screen--callback"><section className="auth-panel"><Link className="brand auth-brand" to="/auth"><span className="brand-symbol" aria-hidden="true"><i /><i /><i /></span><span>softish<span className="brand-store">store</span></span></Link><span className="eyebrow eyebrow--rule">Password reset</span><h1>Choose a new password.</h1>{!configured ? <p className="auth-intro">Supabase Auth is not configured for this deployment.</p> : ready && !user ? <div className="integration-message"><strong>This reset link is missing or expired.</strong><p>Request another password reset from the sign-in page.</p><Link to="/auth?mode=reset">Request a new link</Link></div> : <form className="auth-form" onSubmit={(event) => void submit(event)}><label>New password<input required minLength={8} type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>{error && <p role="alert" className="form-alert form-alert--error">{error}</p>}{notice && <p role="status" className="form-alert form-alert--success">{notice}</p>}<button className="button button--primary auth-submit" disabled={busy}>{busy ? "Updating…" : "Update password"}<KeyRound size={16} /></button></form>}</section></main>;
}
