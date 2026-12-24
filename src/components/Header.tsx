import { ChevronDown, Heart, LayoutDashboard, LogOut, Menu, Search, Settings2, UploadCloud, UserRound, X, ReceiptText, CreditCard } from "lucide-react";
import { useState, type FormEvent, type MouseEvent } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { gameGenres, softwareCategories } from "../data/products";
import { useAuth } from "../state/authContext";
import { useProducts } from "../state/productContext";
import { useWishlist } from "../state/useWishlist";
import { Brand } from "./Brand";

function CategoryMenu() {
  const closeMenu = (event: MouseEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("a")) event.currentTarget.closest("details")?.removeAttribute("open");
  };
  return (
    <details className="nav-category-menu">
      <summary>Categories <ChevronDown size={14} aria-hidden="true" /></summary>
      <div className="category-menu-panel" onClick={closeMenu}>
        <section aria-label="Game genres">
          <h2>Games</h2>
          {gameGenres.filter((item) => item !== "Other").map((genre) => <Link key={genre} to={`/games?genre=${encodeURIComponent(genre)}`}>{genre}</Link>)}
        </section>
        <section aria-label="Software categories">
          <h2>Software</h2>
          {softwareCategories.filter((item) => item !== "Other").map((category) => <Link key={category} to={`/software?category=${encodeURIComponent(category)}`}>{category}</Link>)}
        </section>
      </div>
    </details>
  );
}

export function Header() {
  const [query, setQuery] = useState("");
  const [mobileOpen, setMobileOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const { ids } = useWishlist();
  const { signOut } = useAuth();
  const { products } = useProducts();
  const [signOutError, setSignOutError] = useState("");

  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const normalized = query.trim().toLocaleLowerCase().replace(/[’']/g, "").replace(/\s+/g, " ");
    if (["softy", "who is softy", "softy story", "the story of softy"].includes(normalized)) {
      navigate("/who-is-softy");
      setMobileOpen(false);
      return;
    }
    navigate(`/search${query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ""}`);
    setMobileOpen(false);
  };

  const closeAccountMenu = (event: MouseEvent<HTMLElement>) => {
    if ((event.target as HTMLElement).closest("a, button")) {
      event.currentTarget.closest("details")?.removeAttribute("open");
    }
  };

  const submitSignOut = () => {
    setSignOutError("");
    void signOut().then(() => navigate("/auth", { replace: true })).catch((reason: unknown) => {
      setSignOutError(reason instanceof Error ? reason.message : "Sign out failed.");
    });
  };

  return (
    <header className="site-header">
      <div className="header-main page-frame">
        <Brand />
        <nav className="primary-nav" aria-label="Primary navigation">
          <NavLink to="/discover" className={({ isActive }) => `nav-link${isActive || location.pathname === "/" || location.pathname === "/search" ? " is-active" : ""}`}>Discover</NavLink>
          <NavLink to="/games" className={({ isActive }) => `nav-link${isActive ? " is-active" : ""}`}>Games</NavLink>
          <NavLink to="/software" className={({ isActive }) => `nav-link${isActive ? " is-active" : ""}`}>Software</NavLink>
          <Link className={`nav-link${location.pathname === "/games" && new URLSearchParams(location.search).get("genre") === "Indie" ? " is-active" : ""}`} to="/games?genre=Indie">Indie</Link>
          <NavLink to="/spotlight" className={({ isActive }) => `nav-link${isActive ? " is-active" : ""}`}>Spotlight</NavLink>
          <CategoryMenu />
        </nav>
        <form className="header-search" onSubmit={submitSearch} role="search">
          <label className="sr-only" htmlFor="header-search-input">Search games, software and publishers</label>
          <Search size={17} aria-hidden="true" />
          <input id="header-search-input" list="softish-product-suggestions" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search the store" />
          <button type="submit" aria-label="Search"><span>Search</span></button>
        </form>
        <div className="header-actions">
          <Link className="header-icon-link" to="/wishlist" aria-label={`Wishlist${ids.length ? `, ${ids.length} items` : ""}`}>
            <Heart size={19} strokeWidth={1.8} />{ids.length > 0 && <span className="wishlist-count">{ids.length}</span>}
          </Link>
          <details className="account-menu" onClick={closeAccountMenu}>
            <summary aria-label="Account menu"><UserRound size={18} /><span>Account</span><ChevronDown size={13} aria-hidden="true" /></summary>
            <div className="account-menu-panel">
              <Link to="/account"><UserRound size={16} />Your account</Link>
              <Link to="/settings"><Settings2 size={16} />Settings</Link>
              <Link to="/purchases"><ReceiptText size={16} />Purchases</Link>
              <Link to="/publisher"><LayoutDashboard size={16} />Publisher dashboard</Link>
              <Link to="/publisher/payments"><CreditCard size={16} />Payments and sales</Link>
              <Link to="/publish"><UploadCloud size={16} />Publish your software</Link>
              <button type="button" onClick={submitSignOut}><LogOut size={16} />Sign out</button>
            </div>
          </details>
          <button className="mobile-menu-toggle" type="button" aria-label={mobileOpen ? "Close navigation" : "Open navigation"} aria-expanded={mobileOpen} aria-controls="mobile-primary-nav" onClick={() => setMobileOpen((open) => !open)}>
            {mobileOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </div>
      <form className="header-search header-search--mobile page-frame" onSubmit={submitSearch} role="search">
        <label className="sr-only" htmlFor="mobile-search-input">Search games, software and publishers</label>
        <Search size={17} aria-hidden="true" />
        <input id="mobile-search-input" list="softish-product-suggestions" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search games and software" />
        <button type="submit" aria-label="Search"><Search size={17} /></button>
      </form>
      <datalist id="softish-product-suggestions">{products.flatMap((product) => [product.name, product.developer]).filter((suggestion, index, values) => values.indexOf(suggestion) === index).map((suggestion) => <option value={suggestion} key={suggestion} />)}<option value="Softy's story" /></datalist>
      {mobileOpen && <nav className="mobile-primary-nav page-frame" id="mobile-primary-nav" aria-label="Mobile navigation">
        <NavLink to="/discover" onClick={() => setMobileOpen(false)}>Discover</NavLink>
        <NavLink to="/games" onClick={() => setMobileOpen(false)}>Games</NavLink>
        <NavLink to="/software" onClick={() => setMobileOpen(false)}>Software</NavLink>
        <Link to="/games?genre=Indie" onClick={() => setMobileOpen(false)}>Indie</Link>
        <NavLink to="/spotlight" onClick={() => setMobileOpen(false)}>Spotlight</NavLink>
        <CategoryMenu />
        <Link to="/settings" onClick={() => setMobileOpen(false)}><Settings2 size={16} />Settings</Link>
        <Link className="mobile-publish-link" to="/publish" onClick={() => setMobileOpen(false)}><UploadCloud size={17} />Publish your software</Link>
        {signOutError && <p className="header-error" role="alert">{signOutError}</p>}
      </nav>}
      {signOutError && !mobileOpen && <p className="header-error page-frame" role="alert">{signOutError}</p>}
    </header>
  );
}
