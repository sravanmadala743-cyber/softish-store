import { ArrowLeft, ArrowUpRight, ExternalLink, Heart, CreditCard, LoaderCircle, ArrowDownToLine } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { useEffect, useState } from "react";
import { ProductArtwork } from "../components/ProductArtwork";
import type { Product } from "../data/products";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useProducts } from "../state/productContext";
import { useWishlist } from "../state/useWishlist";
import { supabase } from "../lib/supabase";
import { openCashfreeCheckout } from "../lib/cashfree-checkout";
import { useAuth } from "../state/authContext";

function priceLabel(product: Product) {
  if (product.price.kind === "free") return "Free";
  if (product.price.kind === "paid") return new Intl.NumberFormat(undefined, { style: "currency", currency: product.price.currency }).format(product.price.amount);
  return "Price not listed";
}

function licenseLabel(product: Product) {
  if (product.licenseType === "open-source") return "Open-source";
  if (product.licenseType === "unknown") return "Not confirmed";
  return product.licenseType;
}

export function ProductPage() {
  const { slug } = useParams();
  const { products, loading, error } = useProducts();
  const product = products.find((item) => item.slug === slug);
  const { contains, toggle, error: wishlistError } = useWishlist();
  const { user } = useAuth();
  const [phone, setPhone] = useState(String(user?.user_metadata.phone ?? ""));
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [checkoutError, setCheckoutError] = useState("");
  const [checkoutEnabled, setCheckoutEnabled] = useState(false);
  useDocumentTitle(product?.name ?? "Product listing");

  useEffect(() => {
    if (product?.price.kind !== "paid" || !supabase) return;
    let active = true;
    void supabase.functions.invoke("cashfree-public-status", { body: {} }).then(({ data, error: statusError }) => {
      if (active) setCheckoutEnabled(!statusError && data?.checkoutEnabled === true);
    });
    return () => { active = false; };
  }, [product?.price.kind]);

  if (loading) return <main className="not-found page-frame"><span className="eyebrow">Softish catalogue</span><h1>Loading this listing.</h1><p>Please wait while the approved catalogue is checked.</p></main>;
  if (error) return <main className="not-found page-frame"><span className="eyebrow">Catalogue unavailable</span><h1>We could not load this listing.</h1><p>{error}</p><Link className="button button--primary" to="/discover">Back to Discover <ArrowLeft size={16} /></Link></main>;
  if (!product) return <main className="not-found page-frame"><span className="eyebrow">Listing not found</span><h1>That product is not in the approved catalogue.</h1><p>It may have been removed or its listing address may have changed.</p><Link className="button button--primary" to="/discover">Browse the store <ArrowLeft size={16} /></Link></main>;

  const saved = contains(product.id);
  const category = product.type === "game" ? product.genres.join(", ") || product.category : product.category;

  async function beginCheckout() {
    if (!product) return;
    if (!supabase) { setCheckoutError("Payments are not configured for this Softish installation."); return; }
    setCheckoutBusy(true); setCheckoutError("");
    const { data, error: createError } = await supabase.functions.invoke("cashfree-create-checkout", { body: { productId: product.id, phone } });
    if (createError) {
      const response = createError.context;
      if (response instanceof Response) {
        try { const body = await response.clone().json() as { error?: string }; if (body.error) { setCheckoutError(body.error); setCheckoutBusy(false); return; } } catch { /* Use provider SDK message below. */ }
      }
      setCheckoutError(createError.message); setCheckoutBusy(false); return;
    }
    try { await openCashfreeCheckout(data.environment, data.paymentSessionId); }
    catch (reason) { setCheckoutError(reason instanceof Error ? reason.message : "Cashfree checkout could not be opened."); }
    setCheckoutBusy(false);
  }

  async function downloadFree() {
    if (!product) return;
    if (!supabase) return;
    setCheckoutBusy(true); setCheckoutError("");
    const { data, error: downloadError } = await supabase.functions.invoke("download-purchased-product", { body: { productId: product.id } });
    setCheckoutBusy(false);
    if (downloadError) { setCheckoutError(downloadError.message); return; }
    const url = data?.downloads?.[0]?.url as string | undefined;
    if (url) window.location.assign(url); else setCheckoutError("A verified download is not available.");
  }

  return (
    <main className={`product-page product-page--${product.type} page-frame`}>
      <Link to={product.type === "game" ? "/games" : "/software"} className="back-link"><ArrowLeft size={16} />Back to {product.type === "game" ? "Games" : "Software"}</Link>
      <header className="product-page-heading">
        <span className="eyebrow">{product.type === "game" ? "PC game" : "PC software"} <i /> {category}</span>
        <div className="product-page-heading__title">{product.iconUrl && <img src={product.iconUrl} alt={`${product.name} icon`} />}
          <h1>{product.name}</h1>
        </div>
        <p>By {product.developer}</p>
      </header>

      <div className="product-detail-grid">
        <div className="product-detail-main">
          <div className="detail-artwork"><ProductArtwork product={product} variant="feature" /></div>
          <section className="product-description">
            <span className="eyebrow">About this listing</span>
            <h2>{product.type === "game" ? "About the game" : "About the software"}</h2>
            <p>{product.detailedDescription}</p>
          </section>
          {product.screenshots.length > 0 && <section className="product-gallery"><div><span className="eyebrow">From the publisher</span><h2>Screenshots</h2></div><div className="product-gallery__items">{product.screenshots.map((image, index) => <img key={image} src={image} alt={`${product.name} screenshot ${index + 1}`} loading="lazy" />)}</div></section>}
        </div>

        <aside className="product-detail-side" aria-label="Product information">
          <div className="detail-price"><span>{priceLabel(product)}</span><small>{product.price.kind === "paid" ? "Hosted checkout by Cashfree. A verified payment unlocks a temporary download link." : product.price.kind === "free" ? "Private files are provided through an authorized temporary download." : "This listing does not currently have a Softish checkout or download."}</small></div>
          {product.price.kind === "paid" && (checkoutEnabled ? <div className="product-checkout"><label htmlFor="checkout-phone">Phone for Cashfree checkout<input id="checkout-phone" type="tel" autoComplete="tel" inputMode="tel" required minLength={8} maxLength={12} value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="Indian mobile number" /></label><button className="button button--primary button--wide" type="button" disabled={checkoutBusy || phone.replace(/\D/g, "").length < 8} onClick={() => void beginCheckout()}>{checkoutBusy ? <LoaderCircle size={16} className="spin" /> : <CreditCard size={16} />}Buy now</button><small>Softish confirms orders with Cashfree’s server API. Browser return pages alone cannot grant access.</small></div> : <p className="payment-legal-note">Secure checkout is not available yet. The publisher cannot take payment until Cashfree setup is complete.</p>)}
          {product.price.kind === "free" && product.distributionType === "softish-hosted" && <button className="button button--primary button--wide" type="button" disabled={checkoutBusy} onClick={() => void downloadFree()}>{checkoutBusy ? <LoaderCircle size={16} className="spin" /> : <ArrowDownToLine size={16} />}Download free product</button>}
          {checkoutError && <p className="form-alert form-alert--error" role="alert">{checkoutError}</p>}
          <button className={`button button--outline button--wide ${saved ? "is-saved" : ""}`} type="button" onClick={() => void toggle(product.id)} aria-pressed={saved}>
            <Heart size={17} fill={saved ? "currentColor" : "none"} />{saved ? "Saved to wishlist" : "Add to wishlist"}
          </button>
          {wishlistError && <p className="form-alert form-alert--error" role="alert">Wishlist could not be updated: {wishlistError}</p>}
          <div className="distribution-note"><span className="distribution-mark"><ExternalLink size={18} /></span><div><strong>{product.distributionType === "softish-hosted" ? "Private Softish distribution" : "Store listing only"}</strong><p>{product.distributionType === "softish-hosted" ? "Product files stay private. A signed link is created only after free access or a verified purchase." : "Softish does not host or offer customer downloads for this listing."}</p></div></div>
          <dl className="product-facts">
            <div><dt>Publisher</dt><dd>{product.developer}</dd></div>
            <div><dt>Category</dt><dd>{category}</dd></div>
            <div><dt>Operating systems</dt><dd>{product.operatingSystems.join(", ") || "Not provided"}</dd></div>
            <div><dt>Version</dt><dd>{product.version || "Not provided"}</dd></div>
            <div><dt>License</dt><dd>{product.license} · {licenseLabel(product)}</dd></div>
            {product.systemRequirements && <div><dt>System requirements</dt><dd>{product.systemRequirements}</dd></div>}
            <div><dt>Added</dt><dd><time dateTime={product.dateAdded}>{new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(product.dateAdded))}</time></dd></div>
          </dl>
          {product.officialWebsite && <a className="official-site-link" href={product.officialWebsite} target="_blank" rel="noreferrer">Visit publisher website <ArrowUpRight size={16} /></a>}
          <p className="detail-caveat">Details are supplied by the publisher and reviewed before listing. Approval does not imply a partnership or endorsement.</p>
        </aside>
      </div>
    </main>
  );
}
