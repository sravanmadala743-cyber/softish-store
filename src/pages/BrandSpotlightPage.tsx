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
          <h1 id="brand-spotlight-title">Simple shapes.<br /><em>Considered design.</em></h1>
          <p className="brand-spotlight__lead">The Softish mark was carefully designed by a graphic designer.</p>
          <p>Its geometry is intentionally clean. At a glance, that simplicity can look AI-generated, but the restraint is part of the design: a distinctive symbol that stays clear beside the wordmark and at the small size of a browser tab.</p>
          <Link className="text-link" to="/discover">Explore the store <ArrowRight size={16} /></Link>
        </div>
        <figure className="brand-spotlight__figure">
          <div className="brand-spotlight__stage"><img src={brandMark} alt="Softish Store symbol: a blue curved form, a cyan diamond and a small coral accent." width="512" height="512" /></div>
          <figcaption><span>Softish Store</span><span>Brand symbol</span></figcaption>
        </figure>
      </section>
      <section className="brand-spotlight__note" aria-label="About the Softish symbol">
        <span className="brand-spotlight__note-index">SOFTISH / IDENTITY</span>
        <div><h2>What looks simple can still be deliberate.</h2><p>The mark’s blue, cyan and coral give it a clear presence without taking over the store. We use the symbol with a calm typographic wordmark so it feels at home across the website, from the navigation to the browser tab.</p></div>
      </section>
    </main>
  );
}
