import { ArrowRight, ArrowUpRight } from "lucide-react";
import { Link } from "react-router-dom";
import storeLogo from "../assets/softish-store-logo.png";
import { ProductGrid } from "../components/ProductGrid";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useProducts } from "../state/productContext";

const categories = [
  { title: "Games", eyebrow: "Play", description: "Worlds worth stepping into.", to: "/games" },
  { title: "Creative software", eyebrow: "Make", description: "Tools for image, motion and sound.", to: "/software?category=Image%20editing" },
  { title: "Development tools", eyebrow: "Build", description: "From an idea to a finished release.", to: "/software?category=Development" },
  { title: "Productivity", eyebrow: "Focus", description: "A little more room to think.", to: "/software?category=Productivity" },
  { title: "Utilities", eyebrow: "Tune", description: "Useful additions for a working PC.", to: "/software?category=Utilities" },
];

export function HomePage() {
  useDocumentTitle("Everything digital. One destination.");
  const { products, loading, error } = useProducts();
  const newest = [...products].slice(0, 4);

  return (
    <main>
      <section className="home-hero page-frame">
        <div className="hero-copy"><span className="eyebrow eyebrow--rule">A new independent marketplace</span><h1>Everything digital.<br /><em>One destination.</em></h1><p className="hero-description">Softish brings PC games and useful software into one considered place, with product details from the people who make them.</p><div className="hero-actions"><Link className="button button--primary" to="/games">Browse games <ArrowRight size={16} /></Link><Link className="button button--quiet" to="/software">Explore software <ArrowUpRight size={16} /></Link></div><div className="hero-footnote">Built for independent publishers and curious players</div></div>
        <div className="hero-editorial" role="img" aria-label="Softish Store logo and tagline"><div className="hero-editorial__masthead"><span>SOFTISH STORE</span><span>GAMES / SOFTWARE</span></div><img className="hero-editorial__logo" src={storeLogo} alt="" /><div className="hero-editorial__footer"><span>Everything digital. One destination.</span><span>PC</span></div></div>
      </section>

      {error ? <section className="section page-frame"><div className="catalog-error" role="alert"><strong>Listings are temporarily unavailable.</strong><p>{error}</p></div></section> : products.length > 0 ? <section className="section page-frame"><div className="section-heading"><div><span className="eyebrow">Recently approved</span><h2>New to Softish</h2></div><Link className="text-link" to="/discover">View all listings <ArrowRight size={15} /></Link></div><ProductGrid items={newest} /></section> : !loading ? <section className="section page-frame"><div className="marketplace-empty"><div className="marketplace-empty__index">SOFTISH / 001</div><div><span className="eyebrow">Publisher submissions are open</span><h2>Softish is preparing for its first publishers.</h2><p>There are no approved products to browse yet. Publishers can submit their software for review; each listing is checked before it appears here.</p><Link className="button button--primary" to="/publish">Publish your software <ArrowRight size={16} /></Link></div></div></section> : <section className="section page-frame"><div className="loading-state">Loading approved listings…</div></section>}

      <section className="section section--categories page-frame"><div className="section-heading"><div><span className="eyebrow">Browse the catalogue</span><h2>Games, tools and everyday software</h2></div><p>Choose a category to explore what's available on Softish.</p></div><div className="category-grid">{categories.map((category, index) => <Link className="category-tile" to={category.to} key={category.title}><span className="category-number">0{index + 1} / {category.eyebrow}</span><span className="category-tile__copy"><strong>{category.title}</strong><small>{category.description}</small></span><ArrowUpRight size={16} className="category-arrow" /></Link>)}</div></section>

      <section className="publisher-callout page-frame"><span className="eyebrow eyebrow--light">For independent creators</span><div><h2>Make a place for<br /><em>your next release.</em></h2><p>Submit a game or software product. Files stay private while the Softish team reviews the listing.</p></div><Link className="button button--light" to="/publish">Publish your software <ArrowRight size={16} /></Link></section>

      <section className="closing-note page-frame"><span className="eyebrow">The Softish idea</span><p>Good software should be easy to find.<br /><em>Good games should find their people.</em></p><Link className="text-link" to="/about">A little about Softish <ArrowRight size={15} /></Link></section>
    </main>
  );
}
