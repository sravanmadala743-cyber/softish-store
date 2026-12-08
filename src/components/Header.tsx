import { ArrowRight, Heart, LogOut, Search, UserRound } from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { useWishlist } from "../state/useWishlist";
import { useAuth } from "../state/authContext";

const navItems = [
  { to: "/", label: "Home", end: true },
  { to: "/games", label: "Games" },
  { to: "/software", label: "Software" },
  { to: "/discover", label: "Discover" },
  { to: "/publisher", label: "Publisher dashboard" },
  { to: "/publish", label: "Publish Your Software" },
];

export function Header() {
  const [query, setQuery] = useState("");
  const navigate = useNavigate();
  const { ids } = useWishlist();
  const { signOut } = useAuth();
  const [signOutError, setSignOutError] = useState("");
  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    navigate(`/search${query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ""}`);
  };

  return (
    <header className="site-header">
      <div className="header-inner">
        <div className="header-topline">
          <Link className="brand" to="/" aria-label="Softish Store home">
            <span className="brand-symbol" aria-hidden="true"><i /><i /><i /></span>
            <span>softish<span className="brand-store">store</span></span>
          </Link>
          <form className="header-search" onSubmit={submitSearch} role="search">
            <Search size={17} aria-hidden="true" />
            <label className="sr-only" htmlFor="header-search-input">Search games and software</label>
            <input id="header-search-input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search the store" />
            <button type="submit" aria-label="Submit search"><ArrowRight size={16} /></button>
          </form>
          <div className="header-actions">
            <Link className="header-action wishlist-action" to="/wishlist" aria-label={`Wishlist${ids.length ? `, ${ids.length} items` : ""}`}>
              <Heart size={18} strokeWidth={1.7} /><span>Wishlist</span>{ids.length > 0 && <b>{ids.length}</b>}
            </Link>
            <Link className="header-action account-action" to="/account"><UserRound size={18} strokeWidth={1.7} /><span>Account</span></Link>
            <button className="header-action header-signout" type="button" aria-label="Sign out" title="Sign out" onClick={() => { setSignOutError(""); void signOut().catch((reason: unknown) => setSignOutError(reason instanceof Error ? reason.message : "Sign out failed.")); }}><LogOut size={17} strokeWidth={1.7} /><span>Sign out</span></button>
          </div>
        </div>
        {signOutError && <p className="header-error" role="alert">{signOutError}</p>}
        <nav className="primary-nav" aria-label="Primary navigation">
          {navItems.map((item) => (
            <NavLink key={item.to} to={item.to} end={"end" in item ? item.end : false} className={({ isActive }) => `nav-link${isActive ? " is-active" : ""}${item.to === "/publish" ? " nav-link--publish" : ""}`}>
              {item.label}
            </NavLink>
          ))}
        </nav>
      </div>
    </header>
  );
}
