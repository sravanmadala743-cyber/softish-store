import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { Link } from "react-router-dom";
import { useDocumentTitle } from "../hooks/useDocumentTitle";

export function NotFoundPage() {
  useDocumentTitle("Page not found");
  return <main className="not-found page-frame"><span className="eyebrow">404 · Not here</span><h1>Looks like this page wandered off.</h1><p>Try a search, browse the catalogue, or head back to the front page.</p><div className="hero-actions"><Link className="button button--primary" to="/">Back to the store <ArrowLeft size={16} /></Link><Link className="button button--quiet" to="/discover">Browse the catalogue <ArrowUpRight size={16} /></Link></div></main>;
}
