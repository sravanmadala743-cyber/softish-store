import type { Product } from "../data/products";
import { ProductCard } from "./ProductCard";

export function ProductGrid({ items, emptyTitle = "Nothing here yet", emptyMessage = "Try a different search or remove a filter.", variant = "mixed" }: {
  items: Product[];
  emptyTitle?: string;
  emptyMessage?: string;
  variant?: "games" | "software" | "mixed";
}) {
  if (!items.length) {
    return <div className="empty-state"><span className="eyebrow">No results</span><h2>{emptyTitle}</h2><p>{emptyMessage}</p></div>;
  }
  return <div className={`product-grid product-grid--${variant}`}>{items.map((product) => <ProductCard key={product.id} product={product} />)}</div>;
}
