import { Link } from "react-router-dom";

const copyrightYear = new Date().getFullYear();

export function Footer() {
  return <footer className="site-footer"><div className="footer-inner"><div className="footer-intro"><Link className="brand brand--footer" to="/"><span className="brand-symbol" aria-hidden="true"><i /><i /><i /></span><span>softish<span className="brand-store">store</span></span></Link><p>Everything digital.<br />One destination.</p></div><div className="footer-column"><span className="footer-heading">Explore</span><Link to="/games">Games</Link><Link to="/software">Software</Link><Link to="/discover">Discover</Link><Link to="/wishlist">Wishlist</Link></div><div className="footer-column"><span className="footer-heading">Softish</span><Link to="/about">About Softish</Link><Link to="/contact">Contact</Link><Link to="/publish">Developer submissions</Link></div><div className="footer-column"><span className="footer-heading">Information</span><Link to="/privacy">Privacy</Link><Link to="/terms">Terms</Link><Link to="/account">Your account</Link></div></div><div className="footer-bottom"><span>© {copyrightYear} Softish</span><span>Independent marketplace · Listings reviewed before publication</span></div></footer>;
}
