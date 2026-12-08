import { ArrowLeft, ArrowUpRight, ExternalLink, Heart } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { ProductArtwork } from "../components/ProductArtwork";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useProducts } from "../state/productContext";
import { useWishlist } from "../state/useWishlist";

export function ProductPage() {
  const { slug } = useParams();
  const { products, loading, error } = useProducts();
  const product = products.find((item) => item.slug === slug);
  const { contains, toggle, error: wishlistError } = useWishlist();
  useDocumentTitle(product?.name ?? "Product listing");

  if (loading) return <main className="not-found page-frame"><span className="eyebrow">Softish catalogue</span><h1>Loading this listing.</h1><p>Please wait while the approved product catalogue is checked.</p></main>;
  if (error) return <main className="not-found page-frame"><span className="eyebrow">Catalogue unavailable</span><h1>We could not load this listing.</h1><p>{error}</p><Link className="button button--primary" to="/discover">Back to Discover <ArrowLeft size={16} /></Link></main>;
  if (!product) return <main className="not-found page-frame"><span className="eyebrow">Listing not found</span><h1>That page has moved on.</h1><p>This product is not in the currently approved catalogue.</p><Link className="button button--primary" to="/discover">Back to Discover <ArrowLeft size={16} /></Link></main>;

  const saved = contains(product.id);
  const category = product.type === "game" ? `Game · ${product.genres.join(", ") || product.category}` : `Software · ${product.category}`;

  return (
    <main className="product-page page-frame">
      <Link to={product.type === "game" ? "/games" : "/software"} className="back-link"><ArrowLeft size={15} /> Back to {product.type === "game" ? "Games" : "Software"}</Link>
      <div className="product-detail-grid">
        <div className="product-detail-main"><div className="detail-artwork"><ProductArtwork product={product} variant="feature" /><span className="artwork-note">Original Softish editorial artwork · not official product art</span></div><section className="product-description"><span className="eyebrow">About this listing</span><h2>{product.name}, at a glance</h2><p>{product.detailedDescription}</p></section><section className="product-gallery"><div><span className="eyebrow">Product media</span><h2>Gallery</h2></div><div className="media-empty"><span>Media has not been supplied for this listing.</span><p>Only media reviewed for this store will appear here.</p></div></section></div>
        <aside className="product-detail-side"><div className="detail-heading"><span className="eyebrow eyebrow--rule">Approved listing</span><h1>{product.name}</h1><p>{category}</p></div><div className="detail-price"><span>No price listed</span><small>Softish does not process purchases yet.</small></div><div className="detail-actions"><button className={`button button--outline button--wide ${saved ? "is-saved" : ""}`} type="button" onClick={() => void toggle(product.id)} aria-pressed={saved}><Heart size={16} fill={saved ? "currentColor" : "none"} />{saved ? "Saved to wishlist" : "Add to wishlist"}</button>{wishlistError && <p className="form-alert form-alert--error" role="alert">Wishlist could not be updated: {wishlistError}</p>}</div><div className="distribution-note"><span className="distribution-mark"><ExternalLink size={16} /></span><div><strong>Store listing only</strong><p>Product files remain in private quarantine and are not available for download.</p></div></div><dl className="product-facts"><div><dt>Publisher</dt><dd>{product.developer}</dd></div><div><dt>Category</dt><dd>{product.category}</dd></div><div><dt>Operating systems</dt><dd>{product.operatingSystems.join(", ") || "Not provided"}</dd></div><div><dt>License</dt><dd>{product.license}</dd></div><div><dt>License type</dt><dd>{product.licenseType === "open-source" ? "Open-source" : product.licenseType === "unknown" ? "Not confirmed" : product.licenseType}</dd></div><div><dt>Version</dt><dd>{product.version || "Not provided"}</dd></div><div><dt>Distribution</dt><dd>Listing only · files not hosted for customers</dd></div></dl>{product.officialWebsite && <a className="official-site-link" href={product.officialWebsite} target="_blank" rel="noreferrer">Visit official website <ArrowUpRight size={15} /></a>}<p className="detail-caveat">Product information was supplied by its publisher and reviewed by Softish. Listing approval is not a partnership or endorsement.</p></aside>
      </div>
    </main>
  );
}
