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
      { title: "A marketplace with care", paragraphs: ["Publishers can submit real products and distribution files for review. Listings are not made public automatically, and the current store does not sell products or provide customer downloads.", "Softish is not announcing publisher agreements or partnerships. Each product and its marks remain with their respective owners."] },
      { title: "Built in the open", paragraphs: ["The first release focuses on discovery, publisher submissions, account access and moderation workflows. Payments, customer downloads and a desktop launcher are future infrastructure, not features offered today.", "A listing is published only after moderator approval. Product information is supplied by the publisher and may need further verification before a release can be relied on."] },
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
      { title: "Review before listing", paragraphs: ["Every submission starts in a private review queue. Softish moderators can approve or reject a listing; a publisher cannot approve their own product.", "Distribution rights are the publisher's responsibility. Malware and unauthorized copyrighted software are prohibited. Submitted binaries remain private and quarantined; this release does not configure malware scanning or customer downloads."] },
      { title: "Start a submission", paragraphs: ["Sign in to open the submission form. Supabase credentials and project configuration must be present for account and upload operations to work."] },
    ],
  },
  "/privacy": {
    eyebrow: "Privacy information · pre-release draft", title: "What this storefront stores.",
    intro: "This notice is a technical summary for the current implementation, not a finalized legal privacy policy. Review it against the configured Supabase project, retention rules, hosting and applicable law before public release.",
    sections: [
      { title: "Accounts and publisher submissions", paragraphs: ["Supabase Auth manages sign-in, email verification, password resets and OAuth sessions. The app stores account profile details, wishlist entries, publisher information, product submission metadata, review outcomes and moderation audit records in Supabase.", "Distribution files are uploaded to a private Supabase Storage quarantine bucket. File names, sizes, media type and a SHA-256 hash are stored with the submission. Files are not public downloads. No malware-scanning service is connected in this implementation."] },
      { title: "Services and retention", paragraphs: ["Google, Microsoft or GitHub sign-in sends users through the selected provider and Supabase Auth. Their privacy practices also apply. Hosting and database providers may process service logs according to their own terms.", "Softish has not configured a contact address, retention schedule, analytics integration, payment service or production support process. This draft needs owner and legal review before launch."] },
    ],
  },
  "/terms": {
    eyebrow: "Terms · pre-release draft", title: "Publisher submissions require distribution rights.",
    intro: "This is a pre-release operational summary, not finalized terms of service. It needs legal review and an accountable publisher contact before public release.",
    sections: [
      { title: "Submissions and review", paragraphs: ["A publisher must confirm that they own or have permission to distribute every submitted file and associated intellectual property. Publishers are responsible for accurate product details, license information and distribution rights.", "Malware and unauthorized copyrighted software are prohibited. Softish may reject, suspend or remove listings through its moderation process. Uploads do not create an approved listing, a sale or a customer download."] },
      { title: "Files and product listings", paragraphs: ["Uploaded files are stored privately for review and remain quarantined. This implementation does not connect a malware scanner, public installer hosting, checkout, refunds or customer entitlements.", "Product names, licenses, software, artwork and trademarks belong to their respective owners. An approved listing does not imply a partnership or endorsement."] },
    ],
  },
};

export function InfoPage() {
  const { pathname } = useLocation();
  const content = contentByPath[pathname] ?? contentByPath["/about"];
  useDocumentTitle(content.title);
  return <main className="info-page page-frame"><Link to="/" className="back-link"><ArrowLeft size={15} /> Back to Softish</Link><div className="info-layout"><div className="info-heading"><span className="eyebrow eyebrow--rule">{content.eyebrow}</span><h1>{content.title}</h1><p>{content.intro}</p></div><div className="info-sections">{content.sections.map((section, index) => <section key={section.title}><span className="info-section-index">SOFTISH / {String(index + 1).padStart(2, "0")}</span><h2>{section.title}</h2>{section.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}</section>)}{pathname === "/developers" ? <Link className="text-link" to="/publish">Open publisher submissions <ArrowRight size={15} /></Link> : <Link className="text-link" to="/auth">Continue to sign in <ArrowUpRight size={15} /></Link>}</div></div></main>;
}
