import { Heart } from "lucide-react";
import { Link } from "react-router-dom";
import { ProductGrid } from "../components/ProductGrid";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useWishlist } from "../state/useWishlist";
import { useProducts } from "../state/productContext";

export function WishlistPage() {
  useDocumentTitle("Your wishlist");
  const { ids, error: wishlistError } = useWishlist();
  const { products, loading } = useProducts();
  const items = ids.map((id) => products.find((product) => product.id === id)).filter((item) => item !== undefined);
  return (
    <main className="simple-page page-frame">
      <div className="simple-page__heading"><span className="eyebrow eyebrow--rule"><Heart size={14} /> Saved for later</span><h1>Your wishlist</h1><p>Your wishlist is linked to your signed-in account and protected by database access policies.</p></div>
      {wishlistError && <p className="form-alert form-alert--error" role="alert">Wishlist could not be loaded: {wishlistError}</p>}
      {loading ? <div className="loading-state">Loading wishlist products…</div> : items.length ? <ProductGrid items={items} /> : <div className="wishlist-empty"><div className="wishlist-empty__symbol"><Heart size={22} strokeWidth={1.5} /></div><span className="eyebrow">A fresh start</span><h2>Your list is waiting.</h2><p>Save an approved game or useful tool and it will appear here.</p><div><Link className="button button--primary" to="/discover">Explore the catalogue</Link></div></div>}
    </main>
  );
}
