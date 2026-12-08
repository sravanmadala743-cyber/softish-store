import type { Product } from "../data/products";

const artworkMark: Record<string, string> = {
  godot: "G", blender: "03", krita: "K", gimp: "IMG", obs: "REC", audacity: "AUDIO",
  ancient: "0 AD", transit: "ROUTES", racing: "LAP 01",
};

export function ProductArtwork({ product, variant = "card" }: { product: Product; variant?: "card" | "feature" }) {
  const mark = artworkMark[product.artwork] ?? (product.type === "game" ? "PLAY" : "TOOL");
  return (
    <div className={`product-art product-art--${product.artwork} product-art--${variant}`} aria-hidden="true">
      <span className="art-index">SOFTISH / PRODUCT NOTE</span>
      <span className="art-shape art-shape--one" />
      <span className="art-shape art-shape--two" />
      <span className="art-shape art-shape--three" />
      <span className="art-mark">{mark}</span>
      <span className="art-caption">{product.category.toUpperCase()}</span>
    </div>
  );
}
