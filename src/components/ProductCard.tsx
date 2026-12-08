import { ArrowUpRight, Heart } from "lucide-react";
import { Link } from "react-router-dom";
import type { Product } from "../data/products";
import { useWishlist } from "../state/useWishlist";
import { ProductArtwork } from "./ProductArtwork";

function priceText(product: Product) {
  if (product.price.kind === "free") return "Free download";
  if (product.price.kind === "paid") {
    return new Intl.NumberFormat(undefined, { style: "currency", currency: product.price.currency }).format(product.price.amount);
  }
  return "Price not listed";
}

export function ProductCard({ product }: { product: Product }) {
  const { contains, toggle } = useWishlist();
  const saved = contains(product.id);

  return (
    <article className="product-card">
      <div className="product-card__visual">
        <Link className="product-card__cover-link" to={`/product/${product.slug}`} aria-label={`View ${product.name}`}>
          <ProductArtwork product={product} />
        </Link>
        <button
          className={`icon-button save-button ${saved ? "is-saved" : ""}`}
          type="button"
          aria-label={saved ? `Remove ${product.name} from wishlist` : `Add ${product.name} to wishlist`}
          aria-pressed={saved}
          onClick={() => toggle(product.id)}
        >
          <Heart size={17} strokeWidth={1.7} fill={saved ? "currentColor" : "none"} />
        </button>
      </div>
      <div className="product-card__body">
        <div className="product-card__eyebrow"><span>{product.type === "game" ? "Game" : product.category}</span><span>{priceText(product)}</span></div>
        <Link className="product-card__title" to={`/product/${product.slug}`}>
          <span>{product.name}</span><ArrowUpRight size={16} aria-hidden="true" />
        </Link>
        <p>{product.description}</p>
        <div className="product-card__meta"><span>{product.licenseType === "open-source" ? "Open-source" : product.licenseType}</span><span>{product.operatingSystems.join(" · ")}</span></div>
      </div>
    </article>
  );
}
