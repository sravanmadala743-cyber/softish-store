import { useEffect, useState } from "react";
import { ArrowLeft, LockKeyhole } from "lucide-react";
import { Link } from "react-router-dom";
import { AdsenseReportingPanel } from "../components/AdsenseReportingPanel";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { supabase } from "../lib/supabase";
import { useAuth } from "../state/authContext";

export function AdminAdsensePage() {
  const { user } = useAuth();
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  useDocumentTitle("Advertising reports");

  useEffect(() => {
    let active = true;
    if (!supabase || !user) return () => { active = false; };
    const client = supabase;
    void (async () => {
      try {
        const { data, error: queryError } = await client.from("admin_roles").select("role").eq("user_id", user.id).maybeSingle();
        if (!active) return;
        setAuthorized(!queryError && data?.role === "admin");
        if (queryError) setError(queryError.message);
      } catch {
        if (!active) return;
        setAuthorized(false);
        setError("Could not verify the administrator role. Try again after checking the connection.");
      }
    })();
    return () => { active = false; };
  }, [user]);

  return <main className="dashboard-page page-frame admin-adsense-page">
    <Link className="back-link" to="/admin"><ArrowLeft size={16} />Moderation queue</Link>
    <div className="dashboard-heading"><div><span className="eyebrow eyebrow--rule">Softish operations</span><h1>Advertising reports</h1><p>Private AdSense reporting data for authorized administrators.</p></div><span className="admin-seal"><LockKeyhole size={16} /> Database role protected</span></div>
    {authorized === null ? <p className="loading-state" role="status">Checking administrator access…</p> : authorized ? <AdsenseReportingPanel /> : <div className="catalog-error" role="alert"><strong>Administrator access required.</strong><p>{error || "Your account does not have the database-assigned Softish administrator role."}</p></div>}
  </main>;
}

