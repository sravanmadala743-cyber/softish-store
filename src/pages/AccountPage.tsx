import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, LogOut, Settings2, ShieldCheck, UserRound } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { supabase } from "../lib/supabase";
import { useAuth } from "../state/authContext";

export function AccountPage() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [admin, setAdmin] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useDocumentTitle("Your account");

  useEffect(() => {
    const userId = user?.id;
    if (!userId || !supabase) return;
    void supabase.from("admin_roles").select("role").eq("user_id", userId).maybeSingle()
      .then(({ data }) => setAdmin(data?.role === "admin"));
  }, [user?.id]);

  async function leave() {
    setBusy(true); setError("");
    try { await signOut(); navigate("/auth", { replace: true }); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Sign out failed."); }
    finally { setBusy(false); }
  }

  return (
    <main className="account-page page-frame">
      <span className="eyebrow eyebrow--rule">Your Softish account</span>
      <h1>Account details</h1>
      <p className="account-intro">Your sign-in and publisher activity are connected to this Supabase Auth account.</p>
      <section className="account-card">
        <div className="account-card__mark"><UserRound size={22} /></div>
        <div className="account-card__identity"><span className="eyebrow">Signed in as</span><h2>{user?.email ?? "Account"}</h2><p>{user?.user_metadata.publisher_name ?? "Softish member"}</p></div>
        <span className={`verification-pill ${user?.email_confirmed_at ? "is-verified" : ""}`}>{user?.email_confirmed_at ? <><CheckCircle2 size={14} /> Email verified</> : "Email verification pending"}</span>
      </section>
      <div className="account-links">
        <Link to="/settings"><span><strong>Store settings</strong><small>Adjust motion and catalogue spacing.</small></span><Settings2 size={17} /></Link>
        <Link to="/publisher"><span><strong>Publisher dashboard</strong><small>View and manage your submissions.</small></span><ArrowRight size={17} /></Link>
        <Link to="/publish"><span><strong>Publish your software</strong><small>Send a product and files for automated checks.</small></span><ArrowRight size={17} /></Link>
        {admin && <Link to="/admin"><span><strong>Moderation queue</strong><small>Administrator tools are assigned to your account.</small></span><ShieldCheck size={17} /> </Link>}
        {admin && <Link to="/admin/payments"><span><strong>Payment operations</strong><small>Review payment events, refunds and order issues.</small></span><ShieldCheck size={17} /></Link>}
      </div>
      {error && <p className="form-alert form-alert--error" role="alert">{error}</p>}
      <button className="button button--outline signout-button" type="button" onClick={() => void leave()} disabled={busy}><LogOut size={16} />{busy ? "Signing out…" : "Sign out"}</button>
      <p className="account-note">Wishlist and publisher records are private to your account. They do not imply a purchase or product download.</p>
    </main>
  );
}
