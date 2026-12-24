import { ArrowUpRight, Heart } from "lucide-react";
import { Link } from "react-router-dom";
import type { Product } from "../data/products";
import { useWishlist } from "../state/useWishlist";
import { ProductArtwork } from "./ProductArtwork";
import { GumroadAttribution } from "./GumroadAttribution";
import { normalizeGumroadProductUrl } from "../lib/externalCheckout";

function priceText(product: Product) {
  if (product.price.kind === "free") return "Free";
  if (product.price.kind === "paid") {
    if (product.price.amount === null) return "Paid · price at Gumroad";
    return new Intl.NumberFormat(undefined, { style: "currency", currency: product.price.currency }).format(product.price.amount);
  }
  return "Price not listed";
}

function licenseText(product: Product) {
  if (product.licenseType === "open-source") return "Open-source";
  if (product.licenseType === "unknown") return "License not confirmed";
  return product.licenseType;
}

export function ProductCard({ product }: { product: Product }) {
  const { contains, toggle } = useWishlist();
  const saved = contains(product.id);
  const category = product.type === "game" ? product.genres[0] ?? product.category : product.category;
  const hasValidGumroadCheckout = product.price.kind === "paid"
    && normalizeGumroadProductUrl(product.externalCheckoutUrl ?? "") !== null;

  return (
    <article className={`product-card product-card--${product.type}`}>
      <div className="product-card__visual">
        <Link className="product-card__cover-link" to={`/product/${product.slug}`} aria-label={`View ${product.name}`}>
          <ProductArtwork product={product} />
        </Link>
        <button className={`icon-button save-button ${saved ? "is-saved" : ""}`} type="button"
          aria-label={saved ? `Remove ${product.name} from wishlist` : `Add ${product.name} to wishlist`}
          aria-pressed={saved} onClick={() => toggle(product.id)}>
          <Heart size={18} strokeWidth={1.8} fill={saved ? "currentColor" : "none"} />
        </button>
      </div>
      <div className="product-card__body">
        <div className="product-card__eyebrow"><span>{category}</span><span>{priceText(product)}</span></div>
        <Link className="product-card__title" to={`/product/${product.slug}`}>
          {product.iconUrl && <img className="product-card__icon" src={product.iconUrl} alt="" loading="lazy" />}
          <span>{product.name}</span><ArrowUpRight size={17} aria-hidden="true" />
        </Link>
        <p className="product-card__publisher">By {product.developer}</p>
        {hasValidGumroadCheckout && <GumroadAttribution compact />}
        <p className="product-card__description">{product.description}</p>
        <div className="product-card__meta"><span>{licenseText(product)}</span><span>{product.operatingSystems.join(" · ") || "Platforms not listed"}</span></div>
      </div>
    </article>
  );
}
