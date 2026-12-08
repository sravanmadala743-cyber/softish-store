import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { Link } from "react-router-dom";
import { useDocumentTitle } from "../hooks/useDocumentTitle";

export function NotFoundPage() {
  useDocumentTitle("Page not found");
  return <main className="not-found page-frame"><span className="eyebrow">404 · Page not found</span><h1>We couldn't find that page.</h1><p>Try the catalogue or head back to the Softish homepage.</p><div className="hero-actions"><Link className="button button--primary" to="/">Back home <ArrowLeft size={16} /></Link><Link className="button button--quiet" to="/discover">Explore the catalogue <ArrowUpRight size={16} /></Link></div></main>;
}
