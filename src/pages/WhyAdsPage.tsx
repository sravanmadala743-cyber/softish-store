import { ArrowRight, Heart, ShieldCheck } from "lucide-react";
import { Link } from "react-router-dom";
import { SoftyPortrait } from "../components/SoftyPortrait";
import { useDocumentTitle } from "../hooks/useDocumentTitle";

export function WhyAdsPage() {
  useDocumentTitle("Why ads?");
  return <main className="why-ads-page page-frame">
    <Link to="/discover" className="softy-back-link"><ArrowRight size={15} /> Back to the store</Link>
    <section className="why-ads-letter" aria-labelledby="why-ads-heading">
      <div className="why-ads-letter__art"><SoftyPortrait className="why-ads-softy" alt="Softy, a smiling green dinosaur holding a pink heart-shaped plushie" loading="eager" /><span className="softy-art-caption">A little hello from Softy</span></div>
      <div className="why-ads-letter__copy">
        <span className="eyebrow eyebrow--rule">A note from our mascot</span>
        <h1 id="why-ads-heading">Hey! I’m Softy.<Heart size={27} fill="currentColor" aria-label="with love" /></h1>
        <p className="why-ads-lead">Ever wondered why you might see an advertisement on Softish?</p>
        <p>Softish is a place to discover games, creative tools and useful software from people who make them. Keeping a marketplace running takes servers, storage, bandwidth and security, and those things cost money.</p>
        <p>Carefully placed advertising can help support those running costs while we work to keep the marketplace accessible to creators. Advertising income is never guaranteed, and we can’t promise that any particular ad view will pay for a specific upgrade. If revenue does come in, it may help us improve infrastructure and the experience over time.</p>
        <p>Ads are labelled and kept away from sign-in, publishing, payment and download steps. You never need to click or watch an ad to use a download. An ad’s appearance does not mean Softish has reviewed or endorsed the advertiser, and an ad may not be relevant to you.</p>
        <p className="why-ads-promise"><ShieldCheck size={18} aria-hidden="true" /><span>Softish remains a marketplace first. Ads should be limited, recognisable and separate from real product listings.</span></p>
        <p className="why-ads-thanks">Thanks for helping Softish grow, at your own pace.</p>
        <p className="why-ads-signoff">With love,<br /><strong>Softy</strong> <Heart size={15} fill="currentColor" aria-hidden="true" /></p>
      </div>
    </section>
    <p className="why-ads-disclosure">Advertisements are supplied by third parties. Softish does not guarantee their relevance or endorse the advertised products. Advertising is not required to browse or access downloads.</p>
  </main>;
}

