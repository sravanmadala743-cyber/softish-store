import { ArrowLeft, ArrowRight, ArrowUpRight } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { useDocumentTitle } from "../hooks/useDocumentTitle";

type InfoSection = { title: string; paragraphs: string[] };
type InfoContent = { eyebrow: string; title: string; intro: string; sections: InfoSection[] };

const contentByPath: Record<string, InfoContent> = {
  "/about": {
    eyebrow: "About Softish", title: "A clearer way to find digital things.",
    intro: "Softish is an independent marketplace in development for PC games and useful software, bringing products and their publishers together in one considered place.",
    sections: [
      { title: "A marketplace with care", paragraphs: ["Publishers can submit real products and distribution files. A listing is published automatically only after each file passes ClamAV screening and the required product checks; the current store does not sell products or provide customer downloads.", "Softish is not announcing publisher agreements or partnerships. Each product and its marks remain with their respective owners."] },
      { title: "Built in the open", paragraphs: ["The first release focuses on discovery, publisher submissions, account access and safety checks. Payments, customer downloads and a desktop launcher are future infrastructure, not features offered today.", "Product information is supplied by the publisher. Automated screening helps check uploaded files before a listing appears in the catalogue."] },
    ],
  },
  "/contact": {
    eyebrow: "Contact", title: "A public contact channel is not available yet.",
    intro: "Softish has not published a verified support email or staffed contact channel.",
    sections: [{ title: "Publisher submissions", paragraphs: ["The publisher workspace records product submissions for review when the Softish Supabase project is configured. It is not a support inbox. Do not include sensitive personal information beyond the account and product details required by the submission form."] }],
  },
  "/developers": {
    eyebrow: "For publishers", title: "Submit a product for review.",
    intro: "Independent developers and software publishers can use the authenticated submission flow to send product information and distribution files.",
    sections: [
      { title: "Checks before listing", paragraphs: ["Every submission starts in a private queue. ClamAV screening and product validation run automatically; a publisher cannot approve their own product. Authorized administrators can reject a submission or suspend/remove a live listing.", "Distribution rights are the publisher's responsibility. Malware and unauthorized copyrighted software are prohibited. Submitted binaries remain private and quarantined. The ClamAV service endpoint must be configured before uploads are enabled; Softish does not provide customer downloads in this release."] },
      { title: "Start a submission", paragraphs: ["Sign in to open the submission form. Supabase credentials and project configuration must be present for account and upload operations to work."] },
    ],
  },
  "/privacy": {
    eyebrow: "Privacy information · pre-release draft", title: "What this storefront stores.",
    intro: "This notice is a technical summary for the current implementation, not a finalized legal privacy policy. Review it against the configured Supabase project, retention rules, hosting and applicable law before public release.",
    sections: [
      { title: "Accounts and publisher submissions", paragraphs: ["Supabase Auth manages sign-in, email verification, password resets and OAuth sessions. The app stores account profile details, wishlist entries, publisher information, product submission metadata, scan outcomes and moderation audit records in Supabase.", "Distribution files are uploaded to a private Supabase Storage quarantine bucket. File names, sizes, media type and a SHA-256 hash are stored with the submission. The configured ClamAV gateway receives files over HTTPS for screening. Files remain private and are not public downloads. Uploads stay disabled until the gateway URL and token are configured."] },
      { title: "Advertising", paragraphs: ["Advertising is not active in the current storefront build. The ad integration remains disabled unless Softish has an approved publisher account, configured ad units and configured Google Privacy & messaging consent messages. When enabled, Google may process device, browser and ad interaction information under its own terms and privacy disclosures; review the live account configuration and Google's policies before activation.", "Softish does not require ad clicks or views for access to products or downloads. Advertisements will be labelled and separated from marketplace listings, and will be excluded from authentication, publisher, payment, account and download flows. This notice needs legal review and an update before advertising is enabled."] },
      { title: "Services and retention", paragraphs: ["Google or GitHub sign-in sends users through the selected provider and Supabase Auth. Their privacy practices also apply. Hosting and database providers may process service logs according to their own terms.", "Softish has not configured a contact address, retention schedule, analytics integration, payment service or production support process. This draft needs owner and legal review before launch."] },
    ],
  },
  "/terms": {
    eyebrow: "Terms · pre-release draft", title: "Publisher submissions require distribution rights.",
    intro: "This is a pre-release operational summary, not finalized terms of service. It needs legal review and an accountable publisher contact before public release.",
    sections: [
      { title: "Submissions and screening", paragraphs: ["A publisher must confirm that they own or have permission to distribute every submitted file and associated intellectual property. Publishers are responsible for accurate product details, license information and distribution rights.", "Malware and unauthorized copyrighted software are prohibited. A submission becomes a listing only after automated ClamAV screening and product checks pass. Authorized administrators can reject submissions, suspend listings or remove them from the catalogue."] },
      { title: "Files and product listings", paragraphs: ["Uploaded files are stored privately. Files remain quarantined if a scanner is unavailable, a scan is incomplete or a threat is detected. A product download is available only after the required file scan and, for paid products, a verified payment entitlement.", "Product names, licenses, software, artwork and trademarks belong to their respective owners. An approved listing does not imply a partnership or endorsement."] },
    ],
  },
};

export function InfoPage() {
  const { pathname } = useLocation();
  const content = contentByPath[pathname] ?? contentByPath["/about"];
  useDocumentTitle(content.title);
  return <main className="info-page page-frame"><Link to="/" className="back-link"><ArrowLeft size={15} /> Back to Softish</Link><div className="info-layout"><div className="info-heading"><span className="eyebrow eyebrow--rule">{content.eyebrow}</span><h1>{content.title}</h1><p>{content.intro}</p></div><div className="info-sections">{content.sections.map((section, index) => <section key={section.title}><span className="info-section-index">SOFTISH / {String(index + 1).padStart(2, "0")}</span><h2>{section.title}</h2>{section.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}</section>)}{pathname === "/developers" ? <Link className="text-link" to="/publish">Open publisher submissions <ArrowRight size={15} /></Link> : <Link className="text-link" to="/auth">Continue to sign in <ArrowUpRight size={15} /></Link>}</div></div></main>;
}
