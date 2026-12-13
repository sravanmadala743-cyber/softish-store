import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ArrowDownToLine, ArrowLeft, ArrowRight, Check, CircleAlert, CreditCard, LoaderCircle, RefreshCw, ShieldCheck, TriangleAlert } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "../state/authContext";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { supabase } from "../lib/supabase";

type PaymentConnection = { status: string; provider_status: string; bank_last4: string | null; last_checked_at: string | null };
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
  const [connection, setConnection] = useState<PaymentConnection | null>(null);
  const [sales, setSales] = useState<SaleOrder[]>([]);
  const [refunds, setRefunds] = useState<PaymentRefund[]>([]);
  const [vendorOnboardingEnabled, setVendorOnboardingEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [legalName, setLegalName] = useState(String(user?.user_metadata.publisher_name ?? ""));
  const [phone, setPhone] = useState("");
  const [accountHolder, setAccountHolder] = useState("");
  const [bankAccount, setBankAccount] = useState("");
  const [ifsc, setIfsc] = useState("");
  const [pan, setPan] = useState("");
  useDocumentTitle("Publisher payments");

  const refresh = useCallback(async (showLoading = false) => {
    if (!supabase || !user) return;
    if (showLoading) { setLoading(true); setError(""); }
    const [connectionResult, salesResult, refundResult, configResult] = await Promise.all([
      supabase.from("publisher_payment_connections").select("status,provider_status,bank_last4,last_checked_at").eq("user_id", user.id).maybeSingle(),
      supabase.from("payment_orders").select("id,product_name,amount_minor,currency,status,created_at,paid_at").eq("publisher_id", user.id).order("created_at", { ascending: false }).limit(50),
      supabase.from("payment_refunds").select("id,order_id,requester_id,amount_minor,reason,status,requested_at").eq("publisher_id", user.id).order("requested_at", { ascending: false }).limit(50),
      supabase.functions.invoke("cashfree-public-status", { body: {} }),
    ]);
    if (connectionResult.error) setError(connectionResult.error.message);
    setConnection((connectionResult.data as PaymentConnection | null) ?? null);
    if (salesResult.error) setError((current) => current || salesResult.error?.message || "Sales could not be loaded.");
    setSales((salesResult.data ?? []) as SaleOrder[]);
    if (refundResult.error) setError((current) => current || refundResult.error?.message || "Refund requests could not be loaded.");
    setRefunds((refundResult.data ?? []) as PaymentRefund[]);
    setVendorOnboardingEnabled(!configResult.error && configResult.data?.vendorOnboardingEnabled === true);
    setLoading(false);
  }, [user]);

  useEffect(() => { queueMicrotask(() => void refresh(false)); }, [refresh]);

  async function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!supabase) return;
    setBusy(true); setError(""); setNotice("");
    const { data, error: invokeError } = await supabase.functions.invoke("cashfree-connect-vendor", {
      body: { legalName, phone, accountHolder, bankAccount, ifsc, pan },
    });
    setBusy(false);
    if (invokeError) { setError(await functionError(invokeError)); return; }
    setBankAccount(""); setPan(""); setIfsc(""); setPhone(""); setAccountHolder("");
    setNotice(data?.status === "connected" ? "Cashfree verified the seller connection." : "Seller details were sent to Cashfree. The connection is pending provider verification; paid sales stay disabled until it is active.");
    await refresh(true);
  }

  async function refreshProvider() {
    if (!supabase) return;
    setBusy(true); setError(""); setNotice("");
    const { data, error: invokeError } = await supabase.functions.invoke("cashfree-refresh-vendor", { body: {} });
    setBusy(false);
    if (invokeError) { setError(await functionError(invokeError)); return; }
    setNotice(data?.status === "connected" ? "Cashfree confirms this seller account is active." : `Cashfree status: ${prettyStatus(data?.providerStatus ?? data?.status ?? "pending")}.`);
    await refresh(true);
  }

  async function disable() {
    if (!supabase || !window.confirm("Disable this Cashfree connection for new purchases? Existing paid orders and download access remain in the ledger.")) return;
    setBusy(true); setError("");
    const { error: invokeError } = await supabase.functions.invoke("cashfree-disable-vendor", { body: {} });
    setBusy(false);
    if (invokeError) { setError(await functionError(invokeError)); return; }
    setNotice("The Softish marketplace connection is disabled. Existing orders and entitlements are preserved.");
    await refresh(true);
  }

  async function respondToRefund(refundId: string, action: "process" | "reject") {
    if (!supabase) return;
    setBusy(true); setError(""); setNotice("");
    const { data, error: invokeError } = await supabase.functions.invoke("cashfree-process-refund", { body: { refundId, action } });
    setBusy(false);
    if (invokeError) { setError(await functionError(invokeError)); return; }
    setNotice(data?.status === "processed" ? "Cashfree confirmed the full refund. Download access has been revoked." : data?.status === "rejected" ? "Refund request declined." : "Refund request sent to Cashfree; access remains until Cashfree confirms completion.");
    await refresh(true);
  }

  const connectionLabel = connection?.status === "connected" && connection.provider_status === "ACTIVE"
    ? "Connected and verified" : connection ? prettyStatus(connection.status) : "Not connected";

  return <main className="dashboard-page page-frame publisher-payments-page">
    <Link className="back-link" to="/publisher"><ArrowLeft size={16} />Publisher dashboard</Link>
    <div className="dashboard-heading"><div><span className="eyebrow eyebrow--rule">Publisher workspace</span><h1>Payments and sales</h1><p>Connect a Cashfree Easy Split vendor profile and review your Softish order records.</p></div><span className="payment-connection-state"><i data-state={connection?.status ?? "none"} />{connectionLabel}</span></div>
    {error && <p className="form-alert form-alert--error" role="alert">{error}</p>}{notice && <p className="form-alert form-alert--success" role="status">{notice}</p>}
    <section className="publisher-payment-panel"><div className="publisher-payment-panel__heading"><CreditCard size={20} /><div><span className="eyebrow">Cashfree Easy Split</span><h2>Seller settlement account</h2></div></div>
      <p>Cashfree processes Softish orders and allocates 100% of each item’s price to its verified seller vendor. Softish’s marketplace share is ₹0. Cashfree requires Softish to be approved for its marketplace service; settlement timing and processing charges follow your Cashfree account agreement.</p>
      {!vendorOnboardingEnabled && <p className="form-alert" role="status">Cashfree Easy Split is not configured for this environment. Vendor onboarding and paid sales remain unavailable until Cashfree approval and server credentials are added.</p>}
      {connection?.status === "connected" && connection.provider_status === "ACTIVE" ? <div className="payment-connected-details"><span><Check size={17} /> Cashfree vendor account is active</span><span>Bank ending in {connection.bank_last4 ?? "••••"}</span><span>{connection.last_checked_at ? `Last verified ${new Date(connection.last_checked_at).toLocaleString()}` : "Verification status available"}</span><div><button type="button" className="button button--outline button--small" disabled={busy} onClick={() => void refreshProvider()}><RefreshCw size={15} />Check Cashfree status</button><button type="button" className="text-link" disabled={busy} onClick={() => void disable()}>Disable new sales</button></div></div> : connection ? <div className="payment-connected-details"><p>Provider status: <strong>{prettyStatus(connection.provider_status)}</strong>. Paid purchases are disabled until Cashfree reports the vendor as active.</p><button type="button" className="button button--outline button--small" disabled={busy} onClick={() => void refreshProvider()}><RefreshCw size={15} />Refresh status</button></div> : vendorOnboardingEnabled ? <form className="publisher-form publisher-payment-form" onSubmit={(event) => void connect(event)}>
        <p className="form-section__help">These fields are sent over HTTPS to Cashfree for vendor and bank verification. Softish stores only the Cashfree vendor reference, status and bank’s last four digits. Do not enter UPI PINs, passwords or card details.</p>
        <div className="form-grid"><label>Publisher or business legal name<input required maxLength={120} autoComplete="organization" value={legalName} onChange={(event) => setLegalName(event.target.value)} /></label><label>Account email<input type="email" value={user?.email ?? ""} readOnly /></label><label>Indian phone number<input required inputMode="tel" autoComplete="tel-national" minLength={8} maxLength={12} value={phone} onChange={(event) => setPhone(event.target.value)} /></label><label>Bank account holder<input required maxLength={120} autoComplete="name" value={accountHolder} onChange={(event) => setAccountHolder(event.target.value)} /></label><label>Bank account number<input required type="password" inputMode="numeric" autoComplete="off" minLength={6} maxLength={24} value={bankAccount} onChange={(event) => setBankAccount(event.target.value)} /></label><label>IFSC code<input required autoComplete="off" maxLength={11} value={ifsc} onChange={(event) => setIfsc(event.target.value.toUpperCase())} /></label><label>PAN<input required type="password" autoComplete="off" maxLength={10} value={pan} onChange={(event) => setPan(event.target.value.toUpperCase())} /></label></div>
        <button className="button button--primary" disabled={busy}>{busy ? <><LoaderCircle className="spin" size={16} />Connecting…</> : "Send details to Cashfree for verification"}<ArrowRight size={16} /></button>
      </form> : null}
    </section>
    <section className="sales-section"><div><span className="eyebrow">Order ledger</span><h2>Your sales</h2><p>Payment records are visible to the publisher tied to each order.</p></div>
      {loading ? <div className="loading-state"><LoaderCircle className="spin" />Loading sales…</div> : sales.length ? <div className="payment-order-list">{sales.map((order) => <article key={order.id}><div><strong>{order.product_name}</strong><small>{new Date(order.created_at).toLocaleString()}</small></div><span className={`status-pill status-pill--${order.status}`}>{prettyStatus(order.status)}</span><strong>{formatPrice(order.amount_minor, order.currency)}</strong>{refunds.filter((refund) => refund.order_id === order.id).map((refund) => <div className="refund-detail" key={refund.id}><span>Buyer refund request · {prettyStatus(refund.status)}</span><p>{refund.reason}</p>{["requested", "pending"].includes(refund.status) && <div><button className="button button--outline button--small" disabled={busy} onClick={() => void respondToRefund(refund.id, "process")}>{refund.status === "pending" ? "Retry / check refund" : "Send full refund"}</button>{refund.status === "requested" && <button className="text-link" disabled={busy} onClick={() => void respondToRefund(refund.id, "reject")}>Decline request</button>}</div>}</div>)}</article>)}</div> : <div className="catalog-empty"><h3>No sales recorded</h3><p>Verified Cashfree orders will appear here after customers complete checkout.</p></div>}
    </section>
    <p className="payment-legal-note"><ShieldCheck size={16} /> Seller connection setup is provided by Cashfree. Cashfree may require merchant approval, business/KYC review, supported product-category approval and an executed services agreement before production use.</p>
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
