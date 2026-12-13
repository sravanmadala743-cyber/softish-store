import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownToLine, ArrowLeft, ArrowRight, Check, CircleAlert, CreditCard, ExternalLink, LoaderCircle, RefreshCw, ShieldCheck, TriangleAlert } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "../state/authContext";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { supabase } from "../lib/supabase";

type SaleOrder = { id: string; product_name: string; amount_minor: number; currency: string; status: string; created_at: string; paid_at: string | null };
type BuyerOrder = SaleOrder & { product_id: string; publisher_id: string; provider_payment_id: string | null };
type PaymentRefund = { id: string; order_id: string; requester_id: string; amount_minor: number; reason: string; status: string; requested_at: string };

function formatPrice(amountMinor: number, currency: string) {
  return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 2 }).format(amountMinor / 100);
}

function prettyStatus(status: string) {
  return status.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

async function functionError(error: unknown) {
  if (error && typeof error === "object" && "context" in error) {
    const response = (error as { context?: unknown }).context;
    if (response instanceof Response) {
      try { const body = await response.clone().json() as { error?: string }; if (body.error) return body.error; } catch { /* Use the SDK message. */ }
    }
  }
  return error instanceof Error ? error.message : "The request could not be completed.";
}

export function PublisherPaymentsPage() {
  const { user } = useAuth();
  const [sales, setSales] = useState<SaleOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useDocumentTitle("Payment setup");

  useEffect(() => {
    let active = true;
    if (!supabase || !user) return;
    void supabase.from("payment_orders")
      .select("id,product_name,amount_minor,currency,status,created_at,paid_at")
      .eq("publisher_id", user.id).order("created_at", { ascending: false }).limit(50)
      .then(({ data, error: queryError }) => {
        if (!active) return;
        if (queryError) setError(queryError.message);
        setSales((data ?? []) as SaleOrder[]);
        setLoading(false);
      });
    return () => { active = false; };
  }, [user]);

  return <main className="dashboard-page page-frame publisher-payments-page">
    <Link className="back-link" to="/publisher"><ArrowLeft size={16} />Publisher dashboard</Link>
    <div className="dashboard-heading"><div><span className="eyebrow eyebrow--rule">Publisher workspace</span><h1>Payment setup</h1><p>Cashfree documents a seller-authorized OAuth integration for approved software partners. Softish is not yet enrolled, and its current Tokyo-hosted Supabase project is not cleared to process Cashfree data.</p></div><span className="payment-connection-state"><i data-state="pending" />Partner setup required</span></div>
    <section className="publisher-payment-panel">
      <div className="publisher-payment-panel__heading"><CreditCard size={20} /><div><span className="eyebrow">Seller-owned Cashfree account</span><h2>OAuth connection not enabled</h2></div></div>
      <p>Cashfree’s Partner Platform OAuth is the documented route for a software partner to process payments on a business’s behalf without collecting that business’s Cashfree password or API keys. It requires Cashfree to register Softish as a software partner and issue partner/OAuth credentials. Cashfree’s public Partner Terms also exclude existing Cashfree merchants from Qualified Referral status, so Cashfree must confirm whether a publisher’s existing account is eligible for this OAuth flow. Softish has no partner authorization or credentials today.</p>
      <dl className="payment-setup-status">
        <div><dt>Seller Cashfree account</dt><dd>Not connected</dd></div>
        <div><dt>Mode</dt><dd>Unavailable until partner onboarding</dd></div>
        <div><dt>Payment integration</dt><dd>Cashfree Partner OAuth · not configured</dd></div>
        <div><dt>Webhook verification</dt><dd>Partner webhook not configured</dd></div>
        <div><dt>Payment data location</dt><dd>Tokyo · India approval or isolated India hosting required</dd></div>
        <div><dt>Last successful verification</dt><dd>Never</dd></div>
      </dl>
      <p className="form-alert" role="status">Paid checkout and paid listing submission stay disabled until Cashfree approves Softish’s software-partner integration, clarifies seller eligibility, and the payment data path is made compliant. Cashfree’s Partner Terms require Cashfree Information to be stored and processed in India unless Cashfree approves otherwise in writing. Free and listing-only products remain available. Never send Cashfree API credentials, bank details, PAN, UPI PINs or card information to Softish.</p>
      <Link className="button button--primary" to="/publisher/payments/cashfree-guide">Read the Cashfree setup guide <ArrowRight size={16} /></Link>
    </section>
    <section className="sales-section"><div><span className="eyebrow">Historical order ledger</span><h2>Your sales records</h2><p>Existing payment history is retained. New Softish paid orders are currently unavailable.</p></div>
      {error && <p className="form-alert form-alert--error" role="alert">{error}</p>}
      {loading ? <div className="loading-state"><LoaderCircle className="spin" />Loading records…</div> : sales.length ? <div className="payment-order-list">{sales.map((order) => <article key={order.id}><div><strong>{order.product_name}</strong><small>{new Date(order.created_at).toLocaleString()}</small></div><span className={`status-pill status-pill--${order.status}`}>{prettyStatus(order.status)}</span><strong>{formatPrice(order.amount_minor, order.currency)}</strong></article>)}</div> : <div className="catalog-empty"><h3>No payment records</h3><p>When verified orders exist, their preserved records will appear here.</p></div>}
    </section>
    <p className="payment-legal-note"><TriangleAlert size={16} /> Softish takes ₹0 marketplace commission. Cashfree processing fees and seller settlement terms are set by Cashfree and the seller’s own account agreement.</p>
  </main>;
}

export function CashfreeSellerSetupGuidePage() {
  useDocumentTitle("How to connect Cashfree");
  return <main className="dashboard-page page-frame publisher-payments-page">
    <Link className="back-link" to="/publisher/payments"><ArrowLeft size={16} />Payment setup</Link>
    <div className="publisher-page__intro"><span className="eyebrow eyebrow--rule">Publisher guide · Cashfree</span><h1>How to connect your own Cashfree account to Softish</h1><p>Cashfree publishes a Partner OAuth flow that can let businesses authorize an approved software partner to process payments on their behalf. Softish still needs partner onboarding, partner credentials, a configured webhook, Cashfree confirmation that your account is eligible, and an India-compliant payment data path. There is no working connection or test checkout yet.</p></div>
    <aside className="form-alert" role="note"><strong>Before you begin:</strong> Softish will use Cashfree’s account authorization flow if Cashfree approves it. Never paste API keys, OAuth tokens or webhook secrets into Softish. The current Supabase project is in Tokyo; Cashfree Information must not be sent there unless Cashfree gives prior written approval. The old Easy Split endpoint is retired; do not send seller payment events to it.</aside>
    <div className="cashfree-guide">
      <section><span className="form-section__index">01 / What you need</span><h2>Your own eligible Cashfree account</h2><p>Cashfree processes payments for eligible businesses. In the intended Softish flow, you remain the merchant, authorize Softish through Cashfree, receive settlements through your own Cashfree account and handle provider fees/refunds. Softish’s marketplace commission is ₹0. Cashfree’s fees and eligibility are determined by Cashfree.</p><a className="text-link" href="https://merchant.cashfree.com/merchants/signup" target="_blank" rel="noreferrer">Open Cashfree merchant signup <ExternalLink size={14} /></a></section>
      <section><span className="form-section__index">02 / Apply honestly</span><h2>Describe your actual business and products</h2><p>Use Cashfree’s merchant signup and state that you publish downloadable games or software through a third-party marketplace. Ask Cashfree whether those products and this marketplace payment flow are permitted for your business. Do not claim Softish is an approved integration. Cashfree’s terms require an appropriate service agreement before use.</p><a className="text-link" href="https://www.cashfree.com/tnc" target="_blank" rel="noreferrer">Read Cashfree merchant terms <ExternalLink size={14} /></a></section>
      <section><span className="form-section__index">03 / KYC</span><h2>Complete verification directly with Cashfree</h2><p>Follow the steps displayed in your Cashfree account for identity, business and tax information. Requirements vary by entity type and Cashfree’s review. Enter truthful information and upload documents only to Cashfree’s official dashboard or application flow. Softish does not collect KYC documents.</p></section>
      <section><span className="form-section__index">04 / Bank account</span><h2>Add and verify your own settlement account</h2><p>Use Cashfree’s account onboarding instructions to add a bank account you own or are authorized to represent. Submit bank documents and complete any verification requested by Cashfree. Softish does not see or manage your bank details or settlements.</p></section>
      <section><span className="form-section__index">05 / Enable methods</span><h2>Confirm UPI and card availability</h2><p>Cashfree’s partner gateway documentation lists UPI and cards, with methods subject to merchant approval and account configuration. Ask Cashfree which methods are active for your account and this product category. Softish cannot promise a method until the account is authorized and tested.</p><a className="text-link" href="https://www.cashfree.com/docs/partners/embedded/integration/gateway-integration" target="_blank" rel="noreferrer">Read partner gateway method documentation <ExternalLink size={14} /></a></section>
      <section><span className="form-section__index">06 / Link eligibility</span><h2>Ask whether your account can authorize Softish</h2><p>Cashfree’s OAuth guide says businesses can authorize a software partner without sharing credentials. Its Partner Terms also say an already-onboarded Cashfree merchant is not a Qualified Referral. Before relying on the flow, ask Cashfree in writing whether an existing seller account can be connected to Softish under the OAuth program, or whether sellers must be newly referred/onboarded. Cashfree must also approve Softish and lawful downloadable software sales.</p><a className="text-link" href="https://www.cashfree.com/partner-tnc/" target="_blank" rel="noreferrer">Read Cashfree Partner terms <ExternalLink size={14} /></a></section>
      <section><span className="form-section__index">07 / Softish partner onboarding</span><h2>Softish must be accepted as a software partner</h2><p>Cashfree’s published OAuth prerequisites require the platform to register as a software partner, obtain access to the Partner Dashboard, create an OAuth app and receive a Partner API Key, OAuth Client ID and OAuth Client Secret. These are Softish server credentials; the owner must not send them to sellers or place them in Vite/browser variables. Cashfree’s partner agreement and integration approval are required. No such Softish account or credentials are configured.</p><a className="text-link" href="https://www.cashfree.com/docs/partners/embedded/oauth-flow" target="_blank" rel="noreferrer">Read the official OAuth integration guide <ExternalLink size={14} /></a></section>
      <section><span className="form-section__index">08 / India data residency</span><h2>Resolve the hosting location before Cashfree data is connected</h2><p>Cashfree’s Partner Terms say Cashfree Information must be stored and processed on servers in India and may not be transferred or accessed from outside India without Cashfree’s prior written approval. The connected Softish Supabase project is in Tokyo (<code>ap-northeast-1</code>), so it is not cleared for seller tokens, transaction payloads, webhook bodies or other Cashfree Information. No payment integration is active and no seller Cashfree credentials have been saved in this project.</p><p>Before enabling OAuth, Cashfree must either approve the exact cross-border hosting/access arrangement in writing, or Softish must isolate all Cashfree data and payment processing in an India-hosted backend and storage path. Supabase says a project’s region cannot be changed in place; moving the current project requires creating a new project and migrating it. An isolated India payment service is another possible design, subject to a complete data-flow review.</p><a className="text-link" href="https://www.cashfree.com/partner-tnc/" target="_blank" rel="noreferrer">Cashfree Partner Terms <ExternalLink size={14} /></a><a className="text-link" href="https://supabase.com/docs/guides/platform/regions" target="_blank" rel="noreferrer">Supabase region and migration information <ExternalLink size={14} /></a></section>
      <section><span className="form-section__index">09 / OAuth authorization</span><h2>Authorize from the Cashfree consent page</h2><p>Once Softish’s partner setup and compliant hosting exist, the intended integration asks you to sign in to Cashfree and consent to the requested <code>read_write</code> scope. Cashfree redirects a short-lived authorization code and state to the registered callback. Softish’s backend would exchange that code and keep the resulting access and refresh tokens server-side in an approved India-hosted system unless Cashfree grants written approval for another location. You never enter your password or API secret in Softish. Do not try to create this connection manually yet; the button is unavailable until Cashfree grants partner access and the hosting requirement is resolved.</p></section>
      <section><span className="form-section__index">10 / Webhooks</span><h2>Softish has no active partner webhook yet</h2><p>The Cashfree OAuth guide describes partner events including <code>payment.success</code>, <code>payment.failed</code> and <code>merchant.unlinked</code>, verified with the Partner API Key. The partner webhook URL is configured in the Partner Dashboard. Softish cannot yet give you an active endpoint because its partner account, webhook registration and India-compliant backend verifier are not enabled. Do not use the retired Easy Split webhook URL.</p><a className="text-link" href="https://www.cashfree.com/docs/partners/embedded/oauth-flow" target="_blank" rel="noreferrer">Cashfree OAuth and webhook steps <ExternalLink size={14} /></a></section>
      <section><span className="form-section__index">11 / Sandbox connection</span><h2>Use Cashfree test mode after approval</h2><p>Cashfree documents a sandbox for Embedded Partners and test webhooks. After Softish is accepted and its sandbox credentials are issued, the platform team must configure test credentials on the compliant server. You can then link your eligible test account using OAuth and verify account status. No test payment is available on Softish today.</p><a className="text-link" href="https://www.cashfree.com/docs/partners/embedded/integration/gateway-sandbox-environment" target="_blank" rel="noreferrer">Open Cashfree partner sandbox guide <ExternalLink size={14} /></a></section>
      <section><span className="form-section__index">12 / Test purchase</span><h2>Do not treat a redirect as payment confirmation</h2><p>When sandbox checkout is implemented, use Cashfree’s test instruments and a real Softish test product. The backend must verify the seller identity, Softish order reference, amount, currency and captured payment status through Cashfree’s API/webhook before granting download access. No sandbox purchase flow has passed in Softish yet.</p></section>
      <section><span className="form-section__index">13 / Live mode</span><h2>Go live after both reviews</h2><p>Cashfree must approve your account, KYC, business category and live payment methods. It must also approve Softish’s partner/OAuth integration, confirm seller eligibility and resolve the hosting location. Cashfree’s OAuth guide says partners replace sandbox configuration with production partner credentials and endpoints only after the full flow is tested. Paid Softish checkout remains disabled until those requirements are met.</p></section>
      <section><span className="form-section__index">14 / Settlements and fees</span><h2>Manage your account directly with Cashfree</h2><p>Under the requested seller-owned model, Cashfree’s account agreement sets processing fees, settlement schedules, eligibility and reserves. Sellers are responsible for those charges and for monitoring their own Cashfree settlements. Softish does not deduct commission or operate a seller payout balance.</p></section>
      <section><span className="form-section__index">15 / Refunds</span><h2>Follow your Cashfree account terms</h2><p>Cashfree’s OAuth permission may include payment/refund management, but Softish’s seller refund workflow is not active. Until the approved integration is implemented, handle existing payment/refund matters using the provider and product terms that apply to your account. Never send a buyer’s card data or UPI PIN to anyone.</p></section>
      <section><span className="form-section__index">16 / Troubleshooting</span><h2>Common questions</h2><ul><li><strong>Can I paste Cashfree API keys into Softish?</strong> No. The intended route is partner OAuth; it does not ask for seller API secrets.</li><li><strong>I already have a Cashfree account. Can I link it?</strong> The OAuth guide supports business authorization, but Partner Terms exclude existing merchants from Qualified Referral status. Get Cashfree’s written answer for your account before relying on this flow.</li><li><strong>Why is the setup unavailable?</strong> Softish is not yet registered/approved as a software partner and has no partner/OAuth credentials or webhook. Its Tokyo Supabase region also needs a written Cashfree exception or a separate India-hosted payment data path.</li><li><strong>Can I test a payment now?</strong> No. Sandbox checkout is not implemented or verified in this project yet.</li><li><strong>Can I publish free software?</strong> Yes. Free and listing-only submissions remain available.</li></ul></section>
    </div>
    <p className="payment-legal-note"><ShieldCheck size={16} /> Cashfree alone confirms fees, eligibility, account linking and settlements. This guide describes its published OAuth documentation; it does not mean Softish has partner authorization or functioning payments.</p>
  </main>;
}

export function PurchasesPage() {
  const { user } = useAuth();
  const [orders, setOrders] = useState<BuyerOrder[]>([]);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");
  const [refunds, setRefunds] = useState<PaymentRefund[]>([]);
  const [refundFormId, setRefundFormId] = useState("");
  const [refundReason, setRefundReason] = useState("");
  useDocumentTitle("Your purchases");
  useEffect(() => {
    if (!user || !supabase) return;
    let active = true;
    void Promise.all([
      supabase.from("payment_orders").select("id,product_id,product_name,publisher_id,amount_minor,currency,status,created_at,paid_at,provider_payment_id")
        .eq("buyer_id", user.id).order("created_at", { ascending: false }),
      supabase.from("payment_refunds").select("id,order_id,requester_id,amount_minor,reason,status,requested_at").eq("requester_id", user.id).order("requested_at", { ascending: false }),
    ]).then(([orderResult, refundResult]) => {
        if (!active) return;
        setError(orderResult.error?.message ?? refundResult.error?.message ?? "");
        setOrders((orderResult.data ?? []) as BuyerOrder[]);
        setRefunds((refundResult.data ?? []) as PaymentRefund[]);
      });
    return () => { active = false; };
  }, [user]);
  async function download(productId: string, orderId: string) {
    if (!supabase) return;
    setBusyId(orderId); setError("");
    const { data, error: invokeError } = await supabase.functions.invoke("download-purchased-product", { body: { productId } });
    setBusyId("");
    if (invokeError) { setError(await functionError(invokeError)); return; }
    const first = data?.downloads?.[0]?.url as string | undefined;
    if (!first) { setError("No authorized files are available for download."); return; }
    window.location.assign(first);
  }
  async function requestRefund(orderId: string) {
    if (!supabase || refundReason.trim().length < 5) { setError("Please enter at least five characters explaining the request."); return; }
    setBusyId(orderId); setError("");
    const { error: invokeError } = await supabase.functions.invoke("request-payment-refund", { body: { orderId, reason: refundReason.trim() } });
    setBusyId("");
    if (invokeError) { setError(await functionError(invokeError)); return; }
    setRefundFormId(""); setRefundReason("");
    const { data } = await supabase.from("payment_refunds").select("id,order_id,requester_id,amount_minor,reason,status,requested_at").eq("requester_id", user?.id ?? "").order("requested_at", { ascending: false });
    setRefunds((data ?? []) as PaymentRefund[]);
  }
  const paid = orders.filter((order) => order.status === "paid" || order.status === "partially_refunded");
  return <main className="dashboard-page page-frame"><div className="dashboard-heading"><div><span className="eyebrow eyebrow--rule">Your account</span><h1>Purchases</h1><p>Completed orders and verified product access.</p></div></div>
    {error && <p className="form-alert form-alert--error" role="alert">{error}</p>}
    {orders.length ? <div className="payment-order-list">{orders.map((order) => {
      const refund = refunds.find((item) => item.order_id === order.id);
      return <article key={order.id}><div><strong>{order.product_name}</strong><small>{new Date(order.created_at).toLocaleString()} · Order {order.id.slice(0, 8)}</small></div><span className={`status-pill status-pill--${order.status}`}>{prettyStatus(order.status)}</span><strong>{formatPrice(order.amount_minor, order.currency)}</strong>{paid.includes(order) && <button className="button button--outline button--small" disabled={busyId === order.id} onClick={() => void download(order.product_id, order.id)}>{busyId === order.id ? <LoaderCircle className="spin" size={14} /> : <ArrowDownToLine size={15} />}Download</button>}
        {refund && <div className="refund-detail"><span>Refund request · {prettyStatus(refund.status)}</span><p>{refund.reason}</p></div>}
        {paid.includes(order) && (!refund || refund.status === "rejected") && <div className="refund-action">{refundFormId === order.id ? <form onSubmit={(event) => { event.preventDefault(); void requestRefund(order.id); }}><label htmlFor={`refund-reason-${order.id}`}>Request a full refund from the publisher</label><textarea id={`refund-reason-${order.id}`} required minLength={5} maxLength={1000} value={refundReason} onChange={(event) => setRefundReason(event.target.value)} placeholder="Tell the publisher why you are requesting a refund."/><div><button type="submit" className="button button--outline button--small" disabled={busyId === order.id}>{busyId === order.id ? "Sending…" : "Send request"}</button><button type="button" className="text-link" onClick={() => { setRefundFormId(""); setRefundReason(""); }}>Cancel</button></div></form> : <button className="text-link" onClick={() => { setRefundFormId(order.id); setRefundReason(""); }}>Request a refund</button>}</div>}
      </article>;
    })}</div> : <div className="catalog-empty"><h2>No purchases yet.</h2><p>Paid orders will appear here after Cashfree verifies the captured payment.</p><Link className="button button--primary" to="/discover">Explore the store <ArrowRight size={15} /></Link></div>}
    <p className="payment-legal-note"><TriangleAlert size={16} /> Refund requests go to the publisher, who is responsible for deciding and processing refunds through Cashfree. Softish cannot reverse seller funds.</p>
  </main>;
}

export function PaymentReturnPage() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const orderId = searchParams.get("order_id") ?? "";
  const [status, setStatus] = useState<"checking" | "pending" | "paid" | "failed" | "refunded" | "error">("checking");
  const [hasAccess, setHasAccess] = useState(false);
  const [productName, setProductName] = useState("");
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const checkingRef = useRef(false);
  const terminalStatusRef = useRef(false);
  const [downloadBusy, setDownloadBusy] = useState(false);
  const title = useMemo(() => status === "paid" ? "Payment confirmed" : "Confirming payment", [status]);
  useDocumentTitle(title);

  const checkOrder = useCallback(async () => {
    if (!supabase || !user || !orderId || checkingRef.current) return;
    checkingRef.current = true;
    setChecking(true);
    const { data, error: checkError } = await supabase.functions.invoke("cashfree-order-status", { body: { orderId } });
    checkingRef.current = false;
    setChecking(false);
    if (checkError) { terminalStatusRef.current = true; setStatus("error"); setError(await functionError(checkError)); return; }
    setError(""); setProductName(String(data?.order?.product_name ?? ""));
    setHasAccess(Boolean(data?.hasDownloadAccess));
    const nextStatus = String(data?.order?.status ?? "pending");
    const terminal = ["paid", "failed", "refunded"].includes(nextStatus);
    terminalStatusRef.current = terminal;
    if (nextStatus === "paid") setStatus("paid");
    else if (nextStatus === "failed") setStatus("failed");
    else if (nextStatus === "refunded") setStatus("refunded");
    else setStatus("pending");
  }, [orderId, user]);

  useEffect(() => {
    if (!user || !orderId) { terminalStatusRef.current = true; return; }
    terminalStatusRef.current = false;
    queueMicrotask(() => void checkOrder());
    let elapsed = 0;
    const timer = window.setInterval(() => {
      elapsed += 1800;
      if (terminalStatusRef.current) { window.clearInterval(timer); return; }
      if (elapsed >= 90_000) {
        window.clearInterval(timer);
        setError("Cashfree has not confirmed this order yet. You can check again later from your purchases.");
        return;
      }
      void checkOrder();
    }, 1800);
    return () => window.clearInterval(timer);
  }, [checkOrder, orderId, user]);

  async function download() {
    if (!supabase || !orderId) return;
    setDownloadBusy(true); setError("");
    const { data, error: downloadError } = await supabase.functions.invoke("download-purchased-product", { body: { productId: (await supabase.from("payment_orders").select("product_id").eq("id", orderId).eq("buyer_id", user?.id ?? "").maybeSingle()).data?.product_id } });
    setDownloadBusy(false);
    if (downloadError) { setError(await functionError(downloadError)); return; }
    const file = data?.downloads?.[0]?.url as string | undefined;
    if (!file) { setError("The authorized download is not ready yet."); return; }
    window.location.assign(file);
  }

  if (!user || !orderId) return <main className="payment-result page-frame"><div className="payment-result__mark"><CircleAlert size={24} /></div><span className="eyebrow">Cashfree payment status</span><h1>Order reference missing.</h1><p>This return address does not contain a valid Softish order. Check your purchases or return to the store.</p><div className="payment-result__actions"><Link className="button button--outline" to="/purchases">View purchases</Link><Link className="text-link" to="/discover">Return to the store</Link></div></main>;

  return <main className="payment-result page-frame"><div className="payment-result__mark">{status === "paid" ? <Check size={24} /> : status === "failed" || status === "refunded" || status === "error" ? <CircleAlert size={24} /> : <LoaderCircle className="spin" size={24} />}</div>
    <span className="eyebrow">Cashfree payment status</span><h1>{status === "paid" ? "Payment confirmed." : status === "failed" ? "Payment was not completed." : status === "refunded" ? "This order was refunded." : status === "error" ? "We could not check this order." : "Confirming your payment…"}</h1>
    <p>{status === "paid" ? `${productName || "Your product"} is ready in your purchases.` : status === "pending" || status === "checking" ? "Cashfree is still reporting the payment status. This page checks the verified order with the server; a browser return alone cannot unlock the product." : status === "failed" ? "No download access was granted. You can return to the product page and try again." : status === "refunded" ? "Download access has been removed for the refunded order." : "Please retry the server status check in a moment."}</p>
    {error && <p className="form-alert form-alert--error" role="alert">{error}</p>}
    <div className="payment-result__actions">{status === "paid" && hasAccess && <button className="button button--primary" disabled={downloadBusy} onClick={() => void download()}>{downloadBusy ? <LoaderCircle className="spin" size={16} /> : <ArrowDownToLine size={16} />}Download product</button>}{status === "pending" || status === "checking" || status === "error" ? <button className="button button--outline" disabled={checking} onClick={() => void checkOrder()}><RefreshCw size={15} />Check again</button> : null}<Link className="button button--outline" to="/purchases">View purchases</Link><Link className="text-link" to="/discover">Return to the store</Link></div>
  </main>;
}

type AdminPaymentOrder = { id: string; product_name: string; amount_minor: number; currency: string; status: string; buyer_id: string; publisher_id: string; provider_order_id: string; provider_payment_id: string | null; created_at: string };
type PaymentEvent = { id: string; event_type: string; provider_order_id: string | null; provider_payment_id: string | null; received_at: string };
type PaymentAudit = { id: string; order_id: string | null; action: string; details: Record<string, unknown>; created_at: string };

export function AdminPaymentsPage() {
  const { user } = useAuth();
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [orders, setOrders] = useState<AdminPaymentOrder[]>([]);
  const [refunds, setRefunds] = useState<PaymentRefund[]>([]);
  const [events, setEvents] = useState<PaymentEvent[]>([]);
  const [audit, setAudit] = useState<PaymentAudit[]>([]);
  const [error, setError] = useState("");
  useDocumentTitle("Payment operations");

  useEffect(() => {
    if (!user || !supabase) return;
    let active = true;
    void (async () => {
      const { data: role, error: roleError } = await supabase.from("admin_roles").select("role").eq("user_id", user.id).maybeSingle();
      if (!active) return;
      if (roleError || role?.role !== "admin") { setAuthorized(false); setError(roleError?.message ?? "Your account has no payment-operations role."); return; }
      setAuthorized(true);
      const [orderResult, refundResult, eventResult, auditResult] = await Promise.all([
        supabase.from("payment_orders").select("id,product_name,amount_minor,currency,status,buyer_id,publisher_id,provider_order_id,provider_payment_id,created_at").order("created_at", { ascending: false }).limit(100),
        supabase.from("payment_refunds").select("id,order_id,requester_id,amount_minor,reason,status,requested_at").order("requested_at", { ascending: false }).limit(100),
        supabase.from("payment_events").select("id,event_type,provider_order_id,provider_payment_id,received_at").order("received_at", { ascending: false }).limit(100),
        supabase.from("payment_audit_logs").select("id,order_id,action,details,created_at").order("created_at", { ascending: false }).limit(100),
      ]);
      if (!active) return;
      setError(orderResult.error?.message ?? refundResult.error?.message ?? eventResult.error?.message ?? auditResult.error?.message ?? "");
      setOrders((orderResult.data ?? []) as AdminPaymentOrder[]);
      setRefunds((refundResult.data ?? []) as PaymentRefund[]);
      setEvents((eventResult.data ?? []) as PaymentEvent[]);
      setAudit((auditResult.data ?? []) as PaymentAudit[]);
    })();
    return () => { active = false; };
  }, [user]);

  if (authorized === false) return <main className="dashboard-page page-frame"><span className="eyebrow eyebrow--rule">Restricted area</span><h1>Administrator access required.</h1><p>Payment records require the database-assigned Softish administrator role.</p>{error && <p className="form-alert form-alert--error" role="alert">{error}</p>}<Link className="button button--outline" to="/account">Return to account</Link></main>;
  const attention = orders.filter((order) => !["paid", "refunded"].includes(order.status)).length + refunds.filter((refund) => ["requested", "pending", "failed"].includes(refund.status)).length;
  return <main className="dashboard-page page-frame admin-payments-page"><div className="dashboard-heading"><div><span className="eyebrow eyebrow--rule">Softish operations</span><h1>Payment operations</h1><p>Order, verified notification, refund and audit records. No payment credentials are shown here.</p></div><span className="payment-connection-state"><i data-state={attention ? "pending" : "connected"} />{attention} need attention</span></div>
    {error && <p className="form-alert form-alert--error" role="alert">{error}</p>}
    {authorized !== true ? <div className="loading-state"><LoaderCircle className="spin" />Loading payment operations…</div> : <>
      <section className="sales-section"><div><span className="eyebrow">Orders</span><h2>Latest orders</h2></div>{orders.length ? <div className="payment-order-list">{orders.map((order) => <article key={order.id}><div><strong>{order.product_name}</strong><small>{new Date(order.created_at).toLocaleString()} · {order.id}</small><small>Buyer {order.buyer_id.slice(0, 8)} · Publisher {order.publisher_id.slice(0, 8)}</small></div><span className={`status-pill status-pill--${order.status}`}>{prettyStatus(order.status)}</span><strong>{formatPrice(order.amount_minor, order.currency)}</strong><small>{order.provider_payment_id ? `Payment ${order.provider_payment_id}` : `Provider order ${order.provider_order_id}`}</small></article>)}</div> : <p>No payment orders have been recorded.</p>}</section>
      <section className="sales-section"><div><span className="eyebrow">Refunds</span><h2>Refund queue</h2></div>{refunds.length ? <div className="payment-order-list">{refunds.map((refund) => <article key={refund.id}><div><strong>Order {refund.order_id.slice(0, 8)}</strong><small>{new Date(refund.requested_at).toLocaleString()} · Requested by {refund.requester_id.slice(0, 8)}</small><p>{refund.reason}</p></div><span className={`status-pill status-pill--${refund.status}`}>{prettyStatus(refund.status)}</span><strong>{formatPrice(refund.amount_minor, "INR")}</strong></article>)}</div> : <p>No refunds recorded.</p>}</section>
      <section className="sales-section"><div><span className="eyebrow">Provider notifications</span><h2>Recent signed events</h2><p>Only events that passed Cashfree signature verification are recorded.</p></div>{events.length ? <div className="payment-order-list">{events.map((event) => <article key={event.id}><div><strong>{event.event_type}</strong><small>{new Date(event.received_at).toLocaleString()}</small></div><span>{event.provider_order_id ?? "Unmatched provider order"}</span><small>{event.provider_payment_id ?? "No payment reference"}</small></article>)}</div> : <p>No signed provider events recorded.</p>}</section>
      <section className="sales-section"><div><span className="eyebrow">Audit trail</span><h2>Recent payment actions</h2></div>{audit.length ? <div className="payment-order-list">{audit.map((entry) => <article key={entry.id}><div><strong>{prettyStatus(entry.action)}</strong><small>{new Date(entry.created_at).toLocaleString()} · {entry.order_id ? `Order ${entry.order_id.slice(0, 8)}` : "Platform event"}</small></div><small>{JSON.stringify(entry.details)}</small></article>)}</div> : <p>No payment audit actions recorded.</p>}</section>
    </>}
  </main>;
}
