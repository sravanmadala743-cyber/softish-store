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
      <div className="simple-page__heading"><span className="eyebrow eyebrow--rule"><Heart size={14} /> Saved for later</span><h1>Your wishlist</h1><p>Your saved games and apps stay with this account, so you can come back to them later.</p></div>
      {wishlistError && <p className="form-alert form-alert--error" role="alert">We couldn’t load your wishlist: {wishlistError}</p>}
      {loading ? <div className="loading-state">Loading your saved items…</div> : items.length ? <ProductGrid items={items} /> : <div className="wishlist-empty"><div className="wishlist-empty__symbol"><Heart size={22} strokeWidth={1.5} /></div><span className="eyebrow">Nothing saved yet</span><h2>Keep a few things close.</h2><p>Tap the heart on a game or app and it’ll be here when you want to find it again.</p><div><Link className="button button--primary" to="/discover">Have a look around</Link></div></div>}
    </main>
  );
}
