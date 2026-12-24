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
        setError("We couldn’t confirm your administrator access. Check your connection and try again.");
      }
    })();
    return () => { active = false; };
  }, [user]);

  return <main className="dashboard-page page-frame admin-adsense-page">
    <Link className="back-link" to="/admin"><ArrowLeft size={16} />Product reviews</Link>
    <div className="dashboard-heading"><div><span className="eyebrow eyebrow--rule">Administrator workspace</span><h1>Advertising reports</h1><p>AdSense figures are only visible to authorized administrators.</p></div><span className="admin-seal"><LockKeyhole size={16} /> Admin only</span></div>
    {authorized === null ? <p className="loading-state" role="status">Checking your access…</p> : authorized ? <AdsenseReportingPanel /> : <div className="catalog-error" role="alert"><strong>This page is for administrators.</strong><p>{error || "Your account doesn’t have access to these reports."}</p></div>}
  </main>;
}

