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
      { title: "A little care before a listing goes live", paragraphs: ["Publishers can send in product details and files. Before an eligible listing appears, Softish checks the file type, signature, size, integrity details and required product information. Those checks do not scan for malware.", "Softish has not announced any publisher partnerships. Products, names and artwork belong to their respective owners."] },
      { title: "What Softish does today", paragraphs: ["The store is built around browsing, publisher submissions, accounts and authorized downloads. Paid listings send customers to the publisher’s Gumroad checkout. Softish does not verify those sales or add them to a Softish purchase history.", "Product details and files come from publishers. File checks help confirm that uploads match the supported formats and have the expected integrity information; they cannot tell you whether a file is safe to install."] },
    ],
  },
  "/contact": {
    eyebrow: "Contact", title: "We haven’t opened a public support inbox yet.",
    intro: "There isn’t a verified support email or staffed contact channel to share right now.",
    sections: [{ title: "For publishers", paragraphs: ["If you’re sharing a product, use the publisher workspace. It records submissions when the Softish account and storage services are available, but it isn’t a general support inbox. Only include the account and product details the form asks for."] }],
  },
  "/developers": {
    eyebrow: "For publishers", title: "Made a game or app? Share it here.",
    intro: "Sign in, tell us about your product and send the files you want people to download.",
    sections: [
      { title: "What happens to your submission", paragraphs: ["Softish checks each file’s supported format, signature, size and SHA-256 integrity. It does not scan files for malware, so passing these checks is not a safety certification. An authorized administrator can reject a submission or take a live listing down.", "You’re responsible for having the rights to share everything you submit. Malware and software shared without permission aren’t allowed. Files stay in private storage and are served only through the authorized download flow. Customers should install software only from publishers they trust and use their own security tools."] },
      { title: "Ready to send it in?", paragraphs: ["Sign in to open the submission form. Account and upload features need the Softish services to be configured and available."] },
    ],
  },
  "/privacy": {
    eyebrow: "Privacy · draft for review", title: "Your privacy at Softish.",
    intro: "This is a plain-language summary of the current site, not a finished legal privacy policy. It still needs to be checked against the live services, data-retention rules and applicable law before public release.",
    sections: [
      { title: "Accounts and things you submit", paragraphs: ["Supabase Auth handles sign-in, email confirmation, password resets and Google or GitHub sessions. Supabase also stores profile details, wishlist entries, publisher information, product submissions and moderation records. Older file records may still include information from a previous scanning setup.", "New game and software files go to private Backblaze B2 storage. Older files remain in private Supabase Storage and keep using their existing download path. Softish records details such as filenames, sizes, file types and supported systems. It checks file format and storage integrity, but it does not scan uploads for malware. After access is authorized, a download link is created for the selected file and expires shortly afterward."] },
      { title: "Advertising", paragraphs: ["Ads aren’t active in the current storefront. They can only be turned on after the publisher account, ad units and Google consent messages are set up. If ads are enabled, Google may process device, browser and ad-interaction information under its own privacy terms. The live setup and Google’s policies need review before activation.", "You never have to click or watch an ad to use the store or download a product. Ads are labelled, kept separate from listings and left out of sign-in, publishing, payment, account and download pages. This draft needs legal review and an update before ads go live."] },
      { title: "Other services and data retention", paragraphs: ["When you choose Google or GitHub sign-in, those providers and Supabase Auth handle parts of the sign-in process. Hosting and database providers may also process service logs under their own terms.", "A public contact address, retention schedule, analytics service, active payment service and production support process have not been set up here. The owner needs to review those details and get legal advice before launch."] },
    ],
  },
  "/terms": {
    eyebrow: "Terms · draft for review", title: "Only share what you have the right to share.",
    intro: "These are working terms for the current site, not a final legal agreement. They need legal review and a confirmed publisher contact before public release.",
    sections: [
      { title: "Sending in a product", paragraphs: ["Before submitting, confirm that you own or have permission to distribute every file and all related intellectual property. You’re responsible for accurate product details, licensing information and distribution rights.", "Malware and software shared without permission are prohibited. Softish checks supported file types, signatures, sizes, hashes and required product details, but does not scan uploads for malware. Eligible submissions can go live after these checks. Authorized administrators may reject a submission, suspend a listing or remove it from the catalogue."] },
      { title: "Files and listings", paragraphs: ["Submitted files stay in private storage and are delivered through the site’s authorized download flow. File checks aren’t an antivirus scan and don’t guarantee that software is safe. Publishers remain responsible for their files; customers should install software only from publishers they trust.", "Product names, software, artwork, licenses and trademarks remain the property of their owners. A listing on Softish doesn’t mean that Softish is partnered with or endorses its publisher."] },
    ],
  },
};

export function InfoPage() {
  const { pathname } = useLocation();
  const content = contentByPath[pathname] ?? contentByPath["/about"];
  useDocumentTitle(content.title);
  return <main className="info-page page-frame"><Link to="/" className="back-link"><ArrowLeft size={15} /> Back to the store</Link><div className="info-layout"><div className="info-heading"><span className="eyebrow eyebrow--rule">{content.eyebrow}</span><h1>{content.title}</h1><p>{content.intro}</p></div><div className="info-sections">{content.sections.map((section, index) => <section key={section.title}><span className="info-section-index">SOFTISH / {String(index + 1).padStart(2, "0")}</span><h2>{section.title}</h2>{section.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}</section>)}{pathname === "/developers" ? <Link className="text-link" to="/publish">Start a submission <ArrowRight size={15} /></Link> : <Link className="text-link" to="/auth">Go to sign in <ArrowUpRight size={15} /></Link>}</div></div></main>;
}
