import storeMark from "../assets/softish-store-mark.png";
import type { Product } from "../data/products";

export function ProductArtwork({ product, variant = "card" }: { product: Product; variant?: "card" | "feature" }) {
  if (product.artworkUrl) {
    return <img className={`product-art product-art--${variant}`} src={product.artworkUrl} alt={`${product.name} artwork`} loading="lazy" />;
  }

  return (
    <div className={`product-art product-art--${product.type} product-art--${variant}`} role="img" aria-label={`Publisher artwork has not been supplied for ${product.name}.`}>
      <img src={storeMark} alt="" loading="lazy" />
      <div className="product-art__caption">
        <span>{product.type === "game" ? "Game listing" : "Software listing"}</span>
        <strong>{product.category}</strong>
        <small>Publisher artwork not supplied</small>
      </div>
    </div>
  );
}
