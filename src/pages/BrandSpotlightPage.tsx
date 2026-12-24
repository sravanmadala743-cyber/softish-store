import { ArrowLeft, ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import brandMark from "../assets/softish-mark.png";
import { useDocumentTitle } from "../hooks/useDocumentTitle";

export function BrandSpotlightPage() {
  useDocumentTitle("Brand spotlight");

  return (
    <main className="brand-spotlight page-frame">
      <Link to="/" className="back-link"><ArrowLeft size={15} /> Back to Softish</Link>
      <section className="brand-spotlight__hero" aria-labelledby="brand-spotlight-title">
        <div className="brand-spotlight__copy">
          <span className="eyebrow eyebrow--rule">Spotlight · Softish identity</span>
          <h1 id="brand-spotlight-title">A small mark.<br /><em>A lot of thought.</em></h1>
          <p className="brand-spotlight__lead">A graphic designer carefully shaped the Softish mark.</p>
          <p>The simple geometry is a deliberate choice. It can look almost too clean at first, but that clarity helps the mark sit comfortably beside the wordmark and stay legible in a tiny browser tab.</p>
          <Link className="text-link" to="/discover">Explore the store <ArrowRight size={16} /></Link>
        </div>
        <figure className="brand-spotlight__figure">
          <div className="brand-spotlight__stage"><img src={brandMark} alt="Softish Store symbol: a blue curved form, a cyan diamond and a small coral accent." width="512" height="512" /></div>
          <figcaption><span>Softish Store</span><span>Brand symbol</span></figcaption>
        </figure>
      </section>
      <section className="brand-spotlight__note" aria-label="About the Softish symbol">
        <span className="brand-spotlight__note-index">SOFTISH / IDENTITY</span>
        <div><h2>Simple doesn’t mean accidental.</h2><p>Blue, cyan and a small touch of coral give the symbol its character. Paired with a quieter wordmark, it can live across the site without competing with the games and software people came to see.</p></div>
      </section>
    </main>
  );
}
