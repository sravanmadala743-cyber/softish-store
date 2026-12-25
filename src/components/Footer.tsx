import { Link } from "react-router-dom";
import { Brand } from "./Brand";
import { SoftyPortrait } from "./SoftyPortrait";

const copyrightYear = new Date().getFullYear();

export function Footer() {
  return <footer className="site-footer"><div className="footer-inner"><div className="footer-intro"><Brand className="brand--footer" /><p>Everything digital.<br />One destination.</p><div className="footer-softy"><SoftyPortrait className="footer-softy__image" alt="" /><span>A little heart of Softish</span></div></div><div className="footer-column"><span className="footer-heading">Explore</span><Link to="/games">Games</Link><Link to="/software">Software</Link><Link to="/discover">Discover</Link><Link to="/wishlist">Wishlist</Link></div><div className="footer-column"><span className="footer-heading">Softish</span><Link to="/about">About Softish</Link><Link to="/spotlight">Brand spotlight</Link><Link to="/contact">Contact</Link><Link to="/publish">Share your work</Link></div><div className="footer-column"><span className="footer-heading">Information</span><Link to="/why-ads">Why ads?</Link><Link to="/privacy">Privacy</Link><Link to="/terms">Terms</Link><Link to="/settings">Settings</Link></div><div className="footer-column footer-column--contact"><span className="footer-heading">Email us</span><a href="mailto:support@softish.store">Support</a><a href="mailto:payments@softish.store">Payments</a><a href="mailto:refunds@softish.store">Refunds</a><a href="mailto:partnerships@softish.store">Partnerships</a></div></div><div className="footer-bottom"><span>© {copyrightYear} Softish</span><span>Independent marketplace · Automated checks before publication</span></div></footer>;
}
