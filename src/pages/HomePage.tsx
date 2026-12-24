import {
  ArrowRight, ArrowUpRight, AudioLines, BookOpen, Box, CarFront, Code2, Compass,
  Gamepad2, Ghost, Image, Layers3, Map, Puzzle, ShieldCheck, Sparkles,
  Video, Wrench,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { ProductGrid } from "../components/ProductGrid";
import { ProductGridSkeleton } from "../components/ProductGridSkeleton";
import { ScrollReveal } from "../components/ScrollReveal";
import { SoftyPortrait } from "../components/SoftyPortrait";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useProducts } from "../state/productContext";
import actionBannerArt from "../assets/game-banners/action-storm.jpg";
import adventureBannerArt from "../assets/game-banners/adventure-forest.jpg";
import indieBannerArt from "../assets/game-banners/indie-lake.jpg";

type BrowseCategory = { name: string; to: string; icon: LucideIcon };

const gameCategories: BrowseCategory[] = [
  { name: "Action", to: "/games?genre=Action", icon: Gamepad2 },
  { name: "Adventure", to: "/games?genre=Adventure", icon: Compass },
  { name: "RPG", to: "/games?genre=RPG", icon: BookOpen },
  { name: "Strategy", to: "/games?genre=Strategy", icon: Map },
  { name: "Simulation", to: "/games?genre=Simulation", icon: Layers3 },
  { name: "Racing", to: "/games?genre=Racing", icon: CarFront },
  { name: "Horror", to: "/games?genre=Horror", icon: Ghost },
  { name: "Indie", to: "/games?genre=Indie", icon: Puzzle },
];

const softwareCategories: BrowseCategory[] = [
  { name: "Development", to: "/software?category=Development", icon: Code2 },
  { name: "Video editing", to: "/software?category=Video%20editing", icon: Video },
  { name: "Image editing", to: "/software?category=Image%20editing", icon: Image },
  { name: "3D & animation", to: "/software?category=3D%20and%20animation", icon: Box },
  { name: "Productivity", to: "/software?category=Productivity", icon: Layers3 },
  { name: "Audio", to: "/software?category=Audio", icon: AudioLines },
  { name: "Utilities", to: "/software?category=Utilities", icon: Wrench },
  { name: "Security", to: "/software?category=Security", icon: ShieldCheck },
];

function CategoryShelf({ title, intro, to, categories, tone }: {
  title: string;
  intro: string;
  to: string;
  categories: BrowseCategory[];
  tone: "games" | "software";
}) {
  return (
    <section className={`browse-shelf browse-shelf--${tone} page-frame`}>
      <div className="browse-shelf__heading">
        <div><span className="eyebrow">Browse {tone}</span><h2>{title}</h2><p>{intro}</p></div>
        <Link className="text-link" to={to}>View all {tone} <ArrowRight size={16} /></Link>
      </div>
      <div className="category-grid">
        {categories.map(({ name, to: categoryTo, icon: Icon }, index) => (
          <Link className="category-tile" to={categoryTo} key={name}>
            <span className="category-tile__index">{String(index + 1).padStart(2, "0")}</span>
            <Icon size={22} strokeWidth={1.7} aria-hidden="true" />
            <strong>{name}</strong>
            <ArrowUpRight className="category-tile__arrow" size={16} aria-hidden="true" />
          </Link>
        ))}
      </div>
    </section>
  );
}

export function HomePage() {
  useDocumentTitle("Discover games and software");
  const { products, loading, error } = useProducts();
  const recent = products.slice(0, 4);
  const indie = products.filter((product) => product.type === "game" && product.genres.includes("Indie")).slice(0, 3);
  const artworkGames = products.filter((product) => product.type === "game" && product.artworkUrl).slice(0, 3);
  const fallbackGenres = ["Action", "Adventure", "Indie"]
    .filter((genre) => !artworkGames.some((product) => product.category === genre))
    .slice(0, 3 - artworkGames.length);
  const fallbackBannerArt: Record<string, string> = {
    action: actionBannerArt,
    adventure: adventureBannerArt,
    indie: indieBannerArt,
  };
  const gameBanners = [
    ...artworkGames.map((product) => ({
      key: product.id,
      title: product.name,
      eyebrow: `${product.category} · PC game`,
      to: `/product/${product.slug}`,
      artworkUrl: product.artworkUrl ?? null,
      style: "listing",
    })),
    ...fallbackGenres.map((genre) => ({
      key: genre,
      title: genre,
      eyebrow: "Browse games",
      to: `/games?genre=${encodeURIComponent(genre)}`,
      artworkUrl: null,
      style: genre.toLowerCase(),
    })),
  ];

  return (
    <main className="store-home">
      <section className="home-hero page-frame">
        <div className="hero-copy">
          <span className="eyebrow eyebrow--rule">Softish Store · PC games & software</span>
          <h1>Discover your<br /><span>next favourite.</span></h1>
          <p className="hero-description">Games, creative tools and powerful software. All in one place.</p>
          <div className="hero-actions">
            <Link className="button button--primary" to="/discover">Explore the store <ArrowRight size={17} /></Link>
            <Link className="button button--quiet" to="/publish">Publish your software <ArrowUpRight size={16} /></Link>
          </div>
          <p className="hero-note">Public listings appear after server-side file format and product checks.</p>
        </div>
        <div className="game-banner-panel" aria-label="Discover games on Softish">
          <div className="game-banner-panel__heading"><span>Game discovery</span><Link to="/games">All games <ArrowUpRight size={14} /></Link></div>
          <div className="game-banner-grid">
            {gameBanners.map((banner, index) => (
              <Link
                className={`game-banner-tile game-banner-tile--${index + 1} game-banner-tile--${banner.style}`}
                to={banner.to}
                key={banner.key}
              >
                <img src={banner.artworkUrl ?? fallbackBannerArt[banner.style]} alt="" loading={index === 0 ? "eager" : "lazy"} decoding="async" />
                <span className="game-banner-tile__copy"><small>{banner.eyebrow}</small><strong>{banner.title}</strong></span>
                <ArrowUpRight className="game-banner-tile__arrow" size={17} aria-hidden="true" />
              </Link>
            ))}
          </div>
          <div className="game-banner-panel__foot"><Gamepad2 size={15} /><span>Games by independent publishers and studios</span><Link to="/publish">Publish a game <ArrowRight size={14} /></Link></div>
        </div>
      </section>

      <ScrollReveal><section className="store-shelf page-frame" aria-labelledby="recent-heading">
        <div className="section-heading">
          <div><span className="eyebrow">From the catalogue</span><h2 id="recent-heading">Recently added</h2></div>
          <Link className="text-link" to="/discover">Browse all listings <ArrowRight size={16} /></Link>
        </div>
        {error ? <div className="catalog-error" role="alert"><strong>The catalogue is temporarily unavailable.</strong><p>{error}</p></div> : loading ? <ProductGridSkeleton /> : recent.length ? <ProductGrid items={recent} variant="mixed" /> : (
          <div className="catalog-welcome">
            <div className="catalog-welcome__mark"><Sparkles size={25} strokeWidth={1.5} aria-hidden="true" /></div>
            <div><span className="eyebrow">The first shelf is being prepared</span><h3>We’re welcoming our first publishers.</h3><p>There are no listings yet. Submit a real game or application; it appears after its files and product details pass automated checks.</p></div>
            <Link className="button button--primary" to="/publish">Publish a product <ArrowRight size={16} /></Link>
          </div>
        )}
      </section></ScrollReveal>

      <ScrollReveal><section className="softy-welcome-strip page-frame" aria-label="A welcome from Softy">
        <SoftyPortrait className="softy-welcome-strip__image" alt="Softy, the Softish mascot, hugging a pink heart" />
        <div><span className="eyebrow">A little hello from Softy</span><h2>There’s a heart behind the store.</h2><p>Our curious little mascot is always nearby. Search “Softy” to discover the story of how he found his home.</p></div>
      </section></ScrollReveal>

      <ScrollReveal><CategoryShelf title="Find a game for your kind of play." intro="Browse by genre, from quick sessions to worlds that stay with you." to="/games" categories={gameCategories} tone="games" /></ScrollReveal>
      <ScrollReveal><CategoryShelf title="Tools for the things you make." intro="Explore software for creative work, development and everyday tasks." to="/software" categories={softwareCategories} tone="software" /></ScrollReveal>

      <ScrollReveal><section className="indie-banner page-frame">
        <div className="indie-banner__copy"><span className="eyebrow eyebrow--light">For independent creators</span><h2>Independent work<br /><span>deserves a place.</span></h2><p>Softish welcomes game makers and software publishers. Submissions stay private while automated checks run.</p></div>
        {indie.length ? <div className="indie-banner__list"><span>Indie games on Softish</span><ProductGrid items={indie} variant="games" /></div> : <div className="indie-banner__action"><span>Build something worth sharing?</span><Link className="button button--light" to="/publish">Publish your software <ArrowRight size={16} /></Link></div>}
      </section></ScrollReveal>
    </main>
  );
}
