import { useState } from "react";
import { BarChart3, CircleAlert, LoaderCircle, RefreshCw } from "lucide-react";
import { supabase } from "../lib/supabase";

type AdsenseReport = {
  currency: string | null;
  estimatedEarnings: string;
  impressions: number;
  clicks: number;
  range: string;
};

async function responseError(error: unknown) {
  if (error && typeof error === "object" && "context" in error) {
    const response = (error as { context?: unknown }).context;
    if (response instanceof Response) {
      try {
        const body = await response.clone().json() as { error?: string };
        if (body.error) return body.error;
      } catch { /* Fall through to the SDK error message. */ }
    }
  }
  return error instanceof Error ? error.message : "We couldn’t load the report.";
}

export function AdsenseReportingPanel() {
  const [report, setReport] = useState<AdsenseReport | null>(null);
  const [message, setMessage] = useState("Reports will appear once the AdSense account is approved and reporting access is set up.");
  const [loading, setLoading] = useState(false);

  async function loadReport() {
    if (!supabase) {
      setMessage("The reporting service isn’t connected in this environment.");
      return;
    }
    setLoading(true);
    setMessage("");
    try {
      const { data, error } = await supabase.functions.invoke("adsense-report", { body: {} });
      if (error) {
        setReport(null);
        setMessage(await responseError(error));
        return;
      }
      const result = data as Partial<AdsenseReport> | null;
      if (!result || typeof result.estimatedEarnings !== "string" || typeof result.impressions !== "number" || typeof result.clicks !== "number") {
        setReport(null);
        setMessage("The reporting service didn’t send back all the details.");
        return;
      }
      setReport(result as AdsenseReport);
    } catch (error) {
      setReport(null);
      setMessage(await responseError(error));
    } finally {
      setLoading(false);
    }
  }

  return <section className="adsense-report-panel" aria-labelledby="adsense-report-heading">
    <div className="adsense-report-panel__header"><span className="adsense-report-panel__icon"><BarChart3 size={18} aria-hidden="true" /></span><div><span className="eyebrow">Advertising</span><h2 id="adsense-report-heading">AdSense performance</h2><p>These figures come straight from Google. Nothing is shown until the owner account and reporting access are connected.</p></div></div>
    <button className="button button--outline button--small" type="button" disabled={loading} onClick={() => void loadReport()}>{loading ? <LoaderCircle size={14} className="spin" /> : <RefreshCw size={14} />}{loading ? "Getting the report…" : report ? "Refresh report" : "Get the last 30 days"}</button>
    {report ? <div className="adsense-report-metrics" aria-live="polite">
      <article><span>Estimated earnings · {report.range}</span><strong>{report.estimatedEarnings}{report.currency ? ` ${report.currency}` : " · account currency"}</strong></article>
      <article><span>Impressions</span><strong>{new Intl.NumberFormat().format(report.impressions)}</strong></article>
      <article><span>Clicks</span><strong>{new Intl.NumberFormat().format(report.clicks)}</strong></article>
    </div> : <p className="adsense-report-message" role="status"><CircleAlert size={15} aria-hidden="true" />{message}</p>}
  </section>;
}

