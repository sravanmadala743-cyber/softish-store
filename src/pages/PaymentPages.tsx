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
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

export function PublisherPaymentsPage() {
  const { user } = useAuth();
  const [sales, setSales] = useState<SaleOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useDocumentTitle("External checkout setup");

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
    <div className="dashboard-heading"><div><span className="eyebrow eyebrow--rule">Publisher dashboard</span><h1>Payment setup</h1><p>Paid listings link to your own Gumroad product page. Gumroad takes payment, sends the receipt and delivers the download.</p></div><span className="payment-connection-state"><i data-state="pending" />Gumroad checkout</span></div>
    <section className="publisher-payment-panel">
      <div className="publisher-payment-panel__heading"><CreditCard size={20} /><div><span className="eyebrow">Your own Gumroad page</span><h2>Gumroad handles the sale</h2></div></div>
      <p>Create and manage your product in your Gumroad account. When someone chooses your paid listing on Softish, they’ll go to your Gumroad checkout. Gumroad handles payment, the receipt and the download. Softish does not receive the payment, verify the Gumroad transaction, add it to the buyer’s Softish account or import it into your sales here.</p>
      <dl className="payment-setup-status">
        <div><dt>Softish payment account</dt><dd>Not used</dd></div>
        <div><dt>Where checkout happens</dt><dd>Your Gumroad product page</dd></div>
        <div><dt>Who confirms the sale</dt><dd>Gumroad · Softish can’t see it</dd></div>
        <div><dt>Who sends the paid file</dt><dd>Gumroad</dd></div>
        <div><dt>Softish marketplace commission</dt><dd>₹0</dd></div>
        <div><dt>Gumroad fees and payouts</dt><dd>Set by Gumroad and managed by you</dd></div>
      </dl>
      <p className="form-alert" role="note">Upload the exact customer release to your Gumroad product as well as the private Softish distribution upload. New Softish distribution uploads are screened privately with ClamAV; this does not inspect the separate copy Gumroad serves and is not a safety guarantee. Gumroad determines your eligibility, buyer methods, fees, refunds, verification and payouts. Check India payout availability before relying on Gumroad.</p>
      <Link className="button button--primary" to="/publisher/payments/gumroad-guide">Read the Gumroad seller guide <ArrowRight size={16} /></Link>
      <p className="payment-contact-links">Questions about a listing’s payment link? <a href="mailto:payments@softish.store">payments@softish.store</a> · Refund enquiries: <a href="mailto:refunds@softish.store">refunds@softish.store</a></p>
    </section>
    <section className="sales-section"><div><span className="eyebrow">Older Softish records</span><h2>Past order records</h2><p>This list holds older Softish orders. Sales through Gumroad are only visible in your Gumroad account.</p></div>
      {error && <p className="form-alert form-alert--error" role="alert">{error}</p>}
      {loading ? <div className="loading-state"><LoaderCircle className="spin" />Loading past orders…</div> : sales.length ? <div className="payment-order-list">{sales.map((order) => <article key={order.id}><div><strong>{order.product_name}</strong><small>{new Date(order.created_at).toLocaleString()}</small></div><span className={`status-pill status-pill--${order.status}`}>{prettyStatus(order.status)}</span><strong>{formatPrice(order.amount_minor, order.currency)}</strong></article>)}</div> : <div className="catalog-empty"><h3>No past orders</h3><p>Older Softish orders will appear here if there are any.</p></div>}
    </section>
    <p className="payment-legal-note"><TriangleAlert size={16} /> Softish takes no marketplace commission. Gumroad is a separate checkout provider and charges fees under its current seller terms.</p>
  </main>;
}

export function ExternalCheckoutGuidePage() {
  useDocumentTitle("Gumroad seller guide");
  return <main className="dashboard-page page-frame publisher-payments-page">
    <Link className="back-link" to="/publisher/payments"><ArrowLeft size={16} />Payment setup</Link>
    <div className="publisher-page__intro"><span className="eyebrow eyebrow--rule">A quick seller guide</span><h1>Set up Gumroad for your Softish listing</h1><p>You make and manage your product in your own Gumroad account. Softish shows the listing and sends buyers to your product page. There’s no Softish payment account or seller credential to connect.</p></div>
    <aside className="form-alert" role="note"><strong>Before you start:</strong> Gumroad is a separate checkout and download service. It takes the payment, sets the price and available methods, sends the receipt and file, and applies its own seller terms. Softish can’t confirm a Gumroad sale or unlock a Softish download for it.</aside>
    <div className="external-checkout-guide">
      <section><span className="form-section__index">01 / Account and eligibility</span><h2>Create your own Gumroad account</h2><p>Register directly with Gumroad using your real publisher identity. Complete the account and payout verification Gumroad requests. Check that Gumroad accepts your specific product and region before listing; only sell products you created or have rights to distribute. Resold software, Steam keys and certain externally fulfilled services are prohibited.</p><a className="text-link" href="https://gumroad.com/" target="_blank" rel="noreferrer">Open Gumroad <ExternalLink size={14} /></a><a className="text-link" href="https://gumroad.com/help/article/155-things-you-cant-sell-on-gumroad" target="_blank" rel="noreferrer">Check products Gumroad does not allow <ExternalLink size={14} /></a></section>
      <section><span className="form-section__index">02 / Product and files</span><h2>Create the product on Gumroad</h2><p>In your Gumroad account, create a digital product, upload the exact installer or archive customers will receive, add clear compatibility and license details, and set the current price. Publish it and make sure the product page is available to buyers. Softish’s private file upload is separate and does not feed or synchronize with Gumroad. New Softish distribution uploads are screened privately with ClamAV before listing; that screening is not a safety guarantee, and it does not inspect the copy Gumroad serves.</p><a className="text-link" href="https://gumroad.com/help/article/357-sell-an-ebook" target="_blank" rel="noreferrer">Gumroad’s product setup and file delivery overview <ExternalLink size={14} /></a></section>
      <section><span className="form-section__index">03 / Copy the product link</span><h2>Add your product page to the Softish listing</h2><p>From the product dashboard or its Share tab, copy the published product URL. In your Softish submission, select “Paid · Gumroad checkout” and paste an HTTPS Gumroad product link in the form <code>https://yourname.gumroad.com/l/product</code>. Softish accepts Gumroad product pages only. We do not collect seller credentials.</p><a className="text-link" href="https://gumroad.com/help/article/136-find-your-products-url" target="_blank" rel="noreferrer">Find and copy a Gumroad product URL <ExternalLink size={14} /></a></section>
      <section><span className="form-section__index">04 / Test the customer flow</span><h2>Check checkout and delivery on Gumroad</h2><p>Open the link as a buyer and use Gumroad’s documented test-purchase process before sharing it. Confirm the product, current total, payment methods and delivery files on Gumroad. Gumroad lists local checkout methods such as UPI for buyers in India, but the methods shown depend on buyer location and transaction eligibility. Softish does not receive the result of your test.</p><a className="text-link" href="https://gumroad.com/help/article/62-testing-a-purchase" target="_blank" rel="noreferrer">Gumroad test-purchase instructions <ExternalLink size={14} /></a><a className="text-link" href="https://gumroad.com/help/article/13-getting-paid" target="_blank" rel="noreferrer">Payment methods and seller payout guide <ExternalLink size={14} /></a></section>
      <section><span className="form-section__index">05 / India payouts</span><h2>Review payout availability before you sell</h2><p>Gumroad’s current guide says India-based accounts created now cannot configure bank payouts in Gumroad, and PayPal is offered as the payout method instead. Gumroad says PayPal payouts are in USD and charge a 2% payout fee; its account verification, minimum balance, timing and eligibility conditions also apply. Confirm your own account can receive payouts before publishing paid products.</p><a className="text-link" href="https://gumroad.com/help/article/13-getting-paid" target="_blank" rel="noreferrer">Read the current country-specific payout rules <ExternalLink size={14} /></a></section>
      <section><span className="form-section__index">06 / Fees, refunds and taxes</span><h2>Manage the sale in your Gumroad account</h2><p>Gumroad’s published direct-sale fee is 10% + $0.50 per transaction, plus card processing fees; sales from Gumroad Discover have a different published fee. Gumroad acts as merchant of record for transactions through its services and handles applicable indirect-tax responsibilities described in its terms. Gumroad’s current terms and your account determine eligibility, refunds, chargebacks and payouts. Softish takes ₹0 marketplace commission and does not manage seller balances or refunds.</p><a className="text-link" href="https://gumroad.com/help/article/66-gumroads-fees" target="_blank" rel="noreferrer">Gumroad fee schedule <ExternalLink size={14} /></a><a className="text-link" href="https://gumroad.com/terms" target="_blank" rel="noreferrer">Gumroad Terms of Service <ExternalLink size={14} /></a></section>
      <section><span className="form-section__index">07 / Keep it current</span><h2>Update both pages when something changes</h2><p>Your Gumroad price, files, availability and account status can change without updating Softish. Keep your product page, Softish details, version and support information in step. If the Gumroad product is no longer available, edit or withdraw the Softish listing. Buyers can use the support details shown in Gumroad’s purchase flow.</p></section>
    </div>
    <p className="payment-legal-note"><ShieldCheck size={16} /> Gumroad controls checkout and delivery. Softish receives no webhook, transaction reference, seller verification status or purchase confirmation, so no Gumroad sale is recorded as a Softish purchase. Refund requests for a Gumroad order must go through the seller and Gumroad; <a href="mailto:refunds@softish.store">contact Softish about a site issue</a>.</p>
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
  return <main className="dashboard-page page-frame"><div className="dashboard-heading"><div><span className="eyebrow eyebrow--rule">Your account</span><h1>Purchases</h1><p>This page shows legacy Softish orders only. Gumroad purchases and downloads stay in your Gumroad account.</p></div></div>
    {error && <p className="form-alert form-alert--error" role="alert">{error}</p>}
    {orders.length ? <div className="payment-order-list">{orders.map((order) => {
      const refund = refunds.find((item) => item.order_id === order.id);
      return <article key={order.id}><div><strong>{order.product_name}</strong><small>{new Date(order.created_at).toLocaleString()} · Order {order.id.slice(0, 8)}</small></div><span className={`status-pill status-pill--${order.status}`}>{prettyStatus(order.status)}</span><strong>{formatPrice(order.amount_minor, order.currency)}</strong>{paid.includes(order) && <button className="button button--outline button--small" disabled={busyId === order.id} onClick={() => void download(order.product_id, order.id)}>{busyId === order.id ? <LoaderCircle className="spin" size={14} /> : <ArrowDownToLine size={15} />}Download</button>}
        {refund && <div className="refund-detail"><span>Refund request · {prettyStatus(refund.status)}</span><p>{refund.reason}</p></div>}
        {paid.includes(order) && (!refund || refund.status === "rejected") && <div className="refund-action">{refundFormId === order.id ? <form onSubmit={(event) => { event.preventDefault(); void requestRefund(order.id); }}><label htmlFor={`refund-reason-${order.id}`}>Request a full refund from the publisher</label><textarea id={`refund-reason-${order.id}`} required minLength={5} maxLength={1000} value={refundReason} onChange={(event) => setRefundReason(event.target.value)} placeholder="Tell the publisher why you are requesting a refund."/><div><button type="submit" className="button button--outline button--small" disabled={busyId === order.id}>{busyId === order.id ? "Sending…" : "Send request"}</button><button type="button" className="text-link" onClick={() => { setRefundFormId(""); setRefundReason(""); }}>Cancel</button></div></form> : <button className="text-link" onClick={() => { setRefundFormId(order.id); setRefundReason(""); }}>Request a refund</button>}</div>}
      </article>;
    })}</div> : <div className="catalog-empty"><h2>No Softish order records.</h2><p>Purchases made through a publisher’s Gumroad page will not appear in Softish. Check Gumroad for its receipt, download and purchase support.</p><Link className="button button--primary" to="/discover">Explore the store <ArrowRight size={15} /></Link></div>}
    <p className="payment-legal-note"><TriangleAlert size={16} /> Gumroad purchases are refunded through Gumroad under its terms. Softish does not receive their payment records or control their refunds.</p>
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
    <span className="eyebrow">Legacy Softish payment status</span><h1>{status === "paid" ? "Payment confirmed." : status === "failed" ? "Payment was not completed." : status === "refunded" ? "This order was refunded." : status === "error" ? "We could not check this order." : "Confirming your payment…"}</h1>
    <p>{status === "paid" ? `${productName || "Your product"} is ready in your purchases.` : status === "pending" || status === "checking" ? "This is the retired Softish payment-status route. External Gumroad checkout returns are handled by Gumroad and are not verified here." : status === "failed" ? "No download access was granted. You can return to the product page and try again." : status === "refunded" ? "Download access has been removed for the refunded order." : "Please retry the server status check in a moment."}</p>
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
      <section className="sales-section"><div><span className="eyebrow">Retained legacy records</span><h2>Historical provider events</h2><p>Cashfree events are not active in the current external Gumroad checkout flow. Gumroad transactions are not sent to Softish.</p></div>{events.length ? <div className="payment-order-list">{events.map((event) => <article key={event.id}><div><strong>{event.event_type}</strong><small>{new Date(event.received_at).toLocaleString()}</small></div><span>{event.provider_order_id ?? "Unmatched provider order"}</span><small>{event.provider_payment_id ?? "No payment reference"}</small></article>)}</div> : <p>No historical provider events recorded.</p>}</section>
      <section className="sales-section"><div><span className="eyebrow">Audit trail</span><h2>Recent payment actions</h2></div>{audit.length ? <div className="payment-order-list">{audit.map((entry) => <article key={entry.id}><div><strong>{prettyStatus(entry.action)}</strong><small>{new Date(entry.created_at).toLocaleString()} · {entry.order_id ? `Order ${entry.order_id.slice(0, 8)}` : "Platform event"}</small></div><small>{JSON.stringify(entry.details)}</small></article>)}</div> : <p>No payment audit actions recorded.</p>}</section>
    </>}
  </main>;
}
