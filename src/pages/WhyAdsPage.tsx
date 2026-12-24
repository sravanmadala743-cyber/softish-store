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
        <p>Carefully placed ads may help with those running costs and help keep the store open to creators. Ad income isn’t guaranteed, and a particular ad won’t necessarily pay for a particular improvement. If there is revenue, we may put it toward infrastructure and making the store better over time.</p>
        <p>If ads appear, they’ll be labelled and kept away from sign-in, publishing, payments and downloads. You never have to click or watch one to get a download. An ad doesn’t mean Softish has checked or recommends the advertiser, and it may not be relevant to you.</p>
        <p className="why-ads-promise"><ShieldCheck size={18} aria-hidden="true" /><span>The store comes first. Ads should stay limited, easy to recognise and separate from actual product listings.</span></p>
        <p className="why-ads-thanks">Thanks for being here while Softish grows.</p>
        <p className="why-ads-signoff">With love,<br /><strong>Softy</strong> <Heart size={15} fill="currentColor" aria-hidden="true" /></p>
      </div>
    </section>
    <p className="why-ads-disclosure">Ads come from third parties. Softish doesn’t promise they’ll be relevant and doesn’t endorse the products shown. Ads aren’t required to browse the store or download a product.</p>
  </main>;
}

