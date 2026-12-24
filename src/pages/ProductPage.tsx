import { ArrowLeft, ArrowUpRight, ExternalLink, Heart, LoaderCircle, ArrowDownToLine } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { useState } from "react";
import { ProductArtwork } from "../components/ProductArtwork";
import { GumroadAttribution } from "../components/GumroadAttribution";
import type { Product } from "../data/products";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useProducts } from "../state/productContext";
import { useWishlist } from "../state/useWishlist";
import { supabase } from "../lib/supabase";
import { normalizeGumroadProductUrl } from "../lib/externalCheckout";

function priceLabel(product: Product) {
  if (product.price.kind === "free") return "Free";
  if (product.price.kind === "paid") return product.price.amount === null
    ? "Paid · price shown at checkout"
    : new Intl.NumberFormat(undefined, { style: "currency", currency: product.price.currency }).format(product.price.amount);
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
  const [downloadBusy, setDownloadBusy] = useState(false);
  const [downloadError, setDownloadError] = useState("");
  useDocumentTitle(product?.name ?? "Product listing");

  if (loading) return <main className="not-found page-frame"><span className="eyebrow">Softish catalogue</span><h1>Loading this listing.</h1><p>Please wait while the approved catalogue is checked.</p></main>;
  if (error) return <main className="not-found page-frame"><span className="eyebrow">Catalogue unavailable</span><h1>We could not load this listing.</h1><p>{error}</p><Link className="button button--primary" to="/discover">Back to Discover <ArrowLeft size={16} /></Link></main>;
  if (!product) return <main className="not-found page-frame"><span className="eyebrow">Listing not found</span><h1>That product is not in the approved catalogue.</h1><p>It may have been removed or its listing address may have changed.</p><Link className="button button--primary" to="/discover">Browse the store <ArrowLeft size={16} /></Link></main>;

  const saved = contains(product.id);
  const category = product.type === "game" ? product.genres.join(", ") || product.category : product.category;
  const gumroadCheckoutUrl = product.price.kind === "paid"
    ? normalizeGumroadProductUrl(product.externalCheckoutUrl ?? "")
    : null;

  async function downloadFree() {
    if (!product) return;
    if (!supabase) return;
    setDownloadBusy(true); setDownloadError("");
    const { data, error: downloadError } = await supabase.functions.invoke("download-purchased-product", { body: { productId: product.id } });
    setDownloadBusy(false);
    if (downloadError) { setDownloadError(downloadError.message); return; }
    const url = data?.downloads?.[0]?.url as string | undefined;
    if (url) window.location.assign(url); else setDownloadError("An authorized download is not available.");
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
          <div className="detail-price"><span>{priceLabel(product)}</span><small>{gumroadCheckoutUrl ? "Checkout and paid delivery are handled by the publisher on Gumroad." : product.price.kind === "free" ? "Private files are provided through an authorized temporary download." : product.price.kind === "paid" ? "The publisher’s checkout link is currently unavailable." : "This listing does not currently have a Softish checkout or download."}</small></div>
          {product.price.kind === "paid" && gumroadCheckoutUrl && <>
            <a className="button button--primary button--wide" href={gumroadCheckoutUrl} target="_blank" rel="noopener noreferrer">Continue to Gumroad <ArrowUpRight size={16} /></a>
            <GumroadAttribution />
            <p className="payment-legal-note">You’ll complete the purchase and receive the download through Gumroad. Softish does not receive payment data, verify the transaction, create a purchase entitlement, or deliver this paid file. Gumroad displays the current price and available payment methods.</p>
          </>}
          {product.price.kind === "paid" && !gumroadCheckoutUrl && <p className="form-alert form-alert--error" role="status">A valid Gumroad checkout link is not available for this listing. Contact the publisher.</p>}
          {product.price.kind === "free" && product.distributionType === "softish-hosted" && <button className="button button--primary button--wide" type="button" disabled={downloadBusy} onClick={() => void downloadFree()}>{downloadBusy ? <LoaderCircle size={16} className="spin" /> : <ArrowDownToLine size={16} />}Download free product</button>}
          {downloadError && <p className="form-alert form-alert--error" role="alert">{downloadError}</p>}
          <button className={`button button--outline button--wide ${saved ? "is-saved" : ""}`} type="button" onClick={() => void toggle(product.id)} aria-pressed={saved}>
            <Heart size={17} fill={saved ? "currentColor" : "none"} />{saved ? "Saved to wishlist" : "Add to wishlist"}
          </button>
          {wishlistError && <p className="form-alert form-alert--error" role="alert">Wishlist could not be updated: {wishlistError}</p>}
          <div className="distribution-note"><span className="distribution-mark"><ExternalLink size={18} /></span><div><strong>{product.distributionType === "external-checkout" ? "Publisher checkout and delivery" : product.distributionType === "softish-hosted" ? "Private Softish distribution" : "Store listing only"}</strong><p>{product.distributionType === "external-checkout" ? "The publisher’s Gumroad page handles payment, receipts and paid download delivery. Softish does not synchronize purchase history." : product.distributionType === "softish-hosted" ? "Product files stay private. A short-lived link is created only after authorized access. Softish checks file format and integrity metadata, but does not scan files for malware; only install software from publishers you trust." : "Softish does not host or offer customer downloads for this listing."}</p></div></div>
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
          <p className="detail-caveat">Details and file format are checked against Softish’s listing requirements. Publishers remain responsible for their products and distribution rights; Softish does not malware-scan submitted files.</p>
        </aside>
      </div>
    </main>
  );
}
