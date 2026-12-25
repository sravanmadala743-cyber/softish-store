import { ArrowLeft, ArrowRight, ArrowUpRight } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { useDocumentTitle } from "../hooks/useDocumentTitle";

type InfoSection = { title: string; paragraphs: string[] };
type InfoContent = { eyebrow: string; title: string; intro: string; sections: InfoSection[] };

const contentByPath: Record<string, InfoContent> = {
  "/about": {
    eyebrow: "About Softish", title: "A place for games and useful software.",
    intro: "Softish is an independent marketplace in development. It gives PC players and software users one place to find new things, and gives creators a place to share their work.",
    sections: [
      { title: "A marketplace with care", paragraphs: ["Publishers can submit product information and distribution files. New distribution files are held privately and must pass ClamAV screening and server-side listing checks before publication. A clean scan reduces known-threat risk; it cannot guarantee a file is safe. If the scanner is unavailable, uploads pause.", "Softish is not announcing publisher agreements or partnerships. Each product and its marks remain with their respective owners."] },
      { title: "Built in the open", paragraphs: ["The first release focuses on discovery, publisher submissions, account access and authorized product delivery. Paid product checkout is handled externally by publishers; Softish does not verify external purchases.", "Product information and files are supplied by publishers. Screening looks for known threats, but it is one check in a larger review process and not a safety certificate."] },
    ],
  },
  "/contact": {
    eyebrow: "Contact", title: "Get in touch with Softish.",
    intro: "Choose the inbox that best fits your question. Please include only the details needed to help us understand it.",
    sections: [{ title: "A note for publishers", paragraphs: ["Product submissions still go through the publisher workspace. Email is best for questions about using Softish, billing links, refunds or working together.", "Paid listings use publisher-managed Gumroad checkout. The publisher and Gumroad handle checkout and refunds; Softish does not receive Gumroad payment records."] }],
  },
  "/developers": {
    eyebrow: "For publishers", title: "Made a game or app? Share it here.",
    intro: "Sign in, tell us about your product and send the files you want people to download.",
    sections: [
      { title: "Checks before listing", paragraphs: ["New distribution files are screened privately with ClamAV and checked server-side for supported type, file signature, size and storage integrity before publication. A clean scan is not a safety certification and can miss new or unknown threats. If the scanner is unavailable, distribution uploads and publication pause. Authorized administrators can reject a submission or suspend/remove a live listing.", "Distribution rights are the publisher's responsibility. Malware and unauthorized copyrighted software are prohibited. Distribution files remain in private storage and are available only through authorized delivery. Customers should install only software from publishers they trust and use their own security tools. Older listings may predate this screening."] },
      { title: "Start a submission", paragraphs: ["Sign in to open the submission form. Supabase credentials and project configuration must be present for account and upload operations to work."] },
    ],
  },
  "/privacy": {
    eyebrow: "Privacy · draft for review", title: "Your privacy at Softish.",
    intro: "This is a plain-language summary of the current site, not a finished legal privacy policy. It still needs to be checked against the live services, data-retention rules and applicable law before public release.",
    sections: [
      { title: "Accounts and publisher submissions", paragraphs: ["Supabase Auth manages sign-in, email verification, password resets and OAuth sessions. The app stores account profile details, wishlist entries, publisher information, product submission metadata and moderation audit records in Supabase. Scan records include the verdict, engine version, hash and timestamps.", "New distribution binaries upload directly to private Backblaze B2 storage; older files remain in private Supabase Storage and continue using their existing delivery path. New distribution files are streamed from private storage to the configured ClamAV service, which records scan results and hashes. The scanner does not retain a copy of the file after the request. Older listings may predate scanning. Download links are short-lived and issued per selected file only after authorization."] },
      { title: "Advertising", paragraphs: ["Advertising is not active in the current storefront build. The ad integration remains disabled unless Softish has an approved publisher account, configured ad units and configured Google Privacy & messaging consent messages. When enabled, Google may process device, browser and ad interaction information under its own terms and privacy disclosures; review the live account configuration and Google's policies before activation.", "Softish does not require ad clicks or views for access to products or downloads. Advertisements will be labelled and separated from marketplace listings, and will be excluded from authentication, publisher, payment, account and download flows. This notice needs legal review and an update before advertising is enabled."] },
      { title: "Services and contact", paragraphs: ["Google or GitHub sign-in sends users through the selected provider and Supabase Auth. Their privacy practices also apply. Hosting and database providers may process service logs according to their own terms.", "You can contact Softish at support@softish.store, payments@softish.store, refunds@softish.store or partnerships@softish.store. Do not email passwords, payment card details, UPI PINs or other secrets."] },
    ],
  },
  "/terms": {
    eyebrow: "Terms · draft for review", title: "Only share what you have the right to share.",
    intro: "These are working terms for the current site, not a final legal agreement. They need legal review and a confirmed publisher contact before public release.",
    sections: [
      { title: "Submissions and file checks", paragraphs: ["A publisher must confirm that they own or have permission to distribute every submitted file and associated intellectual property. Publishers are responsible for accurate product details, license information and distribution rights.", "Malware and unauthorized copyrighted software are prohibited. New distribution uploads are held privately while ClamAV screens them and Softish checks file format, signatures, size and storage integrity. Uploads stay private and publication pauses if screening cannot complete. A clean result is not a safety guarantee; older listings may predate the scan. Authorized administrators can reject submissions, suspend listings or remove them from the catalogue."] },
      { title: "Files and product listings", paragraphs: ["Uploaded files are stored privately. Downloads are issued through the site's authorized delivery flow. ClamAV looks for known malware, but it cannot guarantee that software is safe. Publishers remain responsible for submitted files, and users should install only software from publishers they trust.", "Product names, licenses, software, artwork and trademarks belong to their respective owners. An approved listing does not imply a partnership or endorsement."] },
      { title: "Questions and refund requests", paragraphs: ["For Softish site questions, write to support@softish.store. Payment and refund emails are payments@softish.store and refunds@softish.store. Paid listings use publisher-managed Gumroad checkout; refund eligibility and processing remain subject to the seller's and Gumroad's terms. Softish does not receive or reverse Gumroad payments.", "For publisher and collaboration enquiries, use partnerships@softish.store."] },
    ],
  },
};

export function InfoPage() {
  const { pathname } = useLocation();
  const content = contentByPath[pathname] ?? contentByPath["/about"];
  useDocumentTitle(content.title);
  return <main className="info-page page-frame"><Link to="/" className="back-link"><ArrowLeft size={15} /> Back to Softish</Link><div className="info-layout"><div className="info-heading"><span className="eyebrow eyebrow--rule">{content.eyebrow}</span><h1>{content.title}</h1><p>{content.intro}</p></div><div className="info-sections">{content.sections.map((section, index) => <section key={section.title}><span className="info-section-index">SOFTISH / {String(index + 1).padStart(2, "0")}</span><h2>{section.title}</h2>{section.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}</section>)}{pathname === "/contact" && <section className="contact-addresses" aria-label="Softish contact email addresses"><a href="mailto:support@softish.store"><span>General help</span><strong>support@softish.store</strong><ArrowUpRight size={15} /></a><a href="mailto:payments@softish.store"><span>Payment questions</span><strong>payments@softish.store</strong><ArrowUpRight size={15} /></a><a href="mailto:refunds@softish.store"><span>Refund enquiries</span><strong>refunds@softish.store</strong><ArrowUpRight size={15} /></a><a href="mailto:partnerships@softish.store"><span>Partnerships</span><strong>partnerships@softish.store</strong><ArrowUpRight size={15} /></a></section>}{pathname === "/developers" ? <><p className="info-contact-note">Need a hand? <a href="mailto:support@softish.store">support@softish.store</a> · Partnerships: <a href="mailto:partnerships@softish.store">partnerships@softish.store</a></p><Link className="text-link" to="/publish">Open publisher submissions <ArrowRight size={15} /></Link></> : pathname !== "/contact" && <Link className="text-link" to="/auth">Continue to sign in <ArrowUpRight size={15} /></Link>}</div></div></main>;
}
