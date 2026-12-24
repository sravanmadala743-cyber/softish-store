import { ArrowLeft, ArrowUpRight, ExternalLink, Heart, LoaderCircle, ArrowDownToLine } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { useEffect, useState } from "react";
import { ProductArtwork } from "../components/ProductArtwork";
import { GumroadAttribution } from "../components/GumroadAttribution";
import type { Product } from "../data/products";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useProducts } from "../state/productContext";
import { useWishlist } from "../state/useWishlist";
import { supabase } from "../lib/supabase";
import { normalizeGumroadProductUrl } from "../lib/externalCheckout";

function priceLabel(product: Product) {
  if (product.price.kind === "free") return "Free";
  if (product.price.kind === "paid") return product.price.amount === null
    ? "Paid · price shown at checkout"
    : new Intl.NumberFormat(undefined, { style: "currency", currency: product.price.currency }).format(product.price.amount);
  return "Price not listed";
}

function licenseLabel(product: Product) {
  if (product.licenseType === "open-source") return "Open-source";
  if (product.licenseType === "unknown") return "Not confirmed";
  return product.licenseType;
}

type ProductDownloadFile = {
  id: string;
  filename: string;
  bytes: number;
  contentType: string;
  supportedSystems: string[];
};

type ProductPatch = {
  fromVersion: string;
  toVersion: string;
  releaseId: string;
  patchFile: ProductDownloadFile;
  signatureFile: ProductDownloadFile;
};

type ProductReleaseChannel = {
  name: string;
  releaseId: string | null;
  version: string;
  releaseNotes: string;
  publishedAt: string | null;
  files: ProductDownloadFile[];
  patches: ProductPatch[];
};

function fileSize(bytes: number) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GiB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function ProductPage() {
  const { slug } = useParams();
  const { products, loading, error } = useProducts();
  const product = products.find((item) => item.slug === slug);
  const { contains, toggle, error: wishlistError } = useWishlist();
  const [downloadError, setDownloadError] = useState("");
  const [downloadManifest, setDownloadManifest] = useState<{ productId: string; files?: ProductDownloadFile[]; channels?: ProductReleaseChannel[]; error?: string } | null>(null);
  const [downloadingFileId, setDownloadingFileId] = useState<string | null>(null);
  const [selectedChannel, setSelectedChannel] = useState("stable");
  const downloadableProductId = product?.price.kind === "free" && product.distributionType === "softish-hosted" ? product.id : null;
  const currentDownloadManifest = downloadableProductId && downloadManifest?.productId === downloadableProductId ? downloadManifest : null;
  const manifestFiles = currentDownloadManifest?.files ?? [];
  const downloadFilesLoading = Boolean(downloadableProductId && !currentDownloadManifest);
  const downloadFilesError = currentDownloadManifest?.error ?? "";
  useDocumentTitle(product?.name ?? "Product listing");

  useEffect(() => {
    if (!supabase || !downloadableProductId) return;
    let active = true;
    void (async () => {
      try {
        const { data, error } = await supabase.functions.invoke("download-purchased-product", {
          body: { action: "list", productId: downloadableProductId },
        });
        if (!active) return;
        if (error) {
          setDownloadManifest({ productId: downloadableProductId, error: error.message });
        } else {
          const channels = (data?.channels ?? []) as ProductReleaseChannel[];
          setDownloadManifest({ productId: downloadableProductId, files: (data?.files ?? []) as ProductDownloadFile[], channels });
          if (channels.length && !channels.some((entry) => entry.name === selectedChannel)) {
            setSelectedChannel(channels.some((entry) => entry.name === "stable") ? "stable" : channels[0].name);
          }
        }
      } catch {
        if (active) setDownloadManifest({ productId: downloadableProductId, error: "The download list could not be loaded. Try again in a moment." });
      }
    })();
    return () => { active = false; };
  }, [downloadableProductId, selectedChannel]);

  if (loading) return <main className="not-found page-frame"><span className="eyebrow">Softish catalogue</span><h1>Loading this listing.</h1><p>Please wait while the approved catalogue is checked.</p></main>;
  if (error) return <main className="not-found page-frame"><span className="eyebrow">Catalogue unavailable</span><h1>We could not load this listing.</h1><p>{error}</p><Link className="button button--primary" to="/discover">Back to Discover <ArrowLeft size={16} /></Link></main>;
  if (!product) return <main className="not-found page-frame"><span className="eyebrow">Listing not found</span><h1>That product is not in the approved catalogue.</h1><p>It may have been removed or its listing address may have changed.</p><Link className="button button--primary" to="/discover">Browse the store <ArrowLeft size={16} /></Link></main>;

  const saved = contains(product.id);
  const category = product.type === "game" ? product.genres.join(", ") || product.category : product.category;
  const gumroadCheckoutUrl = product.price.kind === "paid"
    ? normalizeGumroadProductUrl(product.externalCheckoutUrl ?? "")
    : null;
  const downloadChannels = currentDownloadManifest?.channels ?? [];
  const activeDownloadChannel = downloadChannels.find((entry) => entry.name === selectedChannel)
    ?? downloadChannels.find((entry) => entry.name === "stable") ?? downloadChannels[0];
  const downloadFiles = activeDownloadChannel?.files ?? manifestFiles;

  async function downloadFile(fileId: string, releaseId?: string | null, downloadKind: "build" | "patch" | "signature" = "build") {
    if (!product || !supabase) return;
    setDownloadingFileId(fileId); setDownloadError("");
    try {
      const { data, error: requestError } = await supabase.functions.invoke("download-purchased-product", {
        body: { action: "download", productId: product.id, fileId, ...(releaseId ? { releaseId } : {}), downloadKind },
      });
      if (requestError) throw requestError;
      const url = data?.file?.url as string | undefined;
      if (url) window.location.assign(url);
      else setDownloadError("An authorized download is not available.");
    } catch (requestError) {
      setDownloadError(requestError instanceof Error ? requestError.message : "The download could not be authorized. Try again.");
    } finally {
      setDownloadingFileId(null);
    }
  }

  return (
    <main className={`product-page product-page--${product.type} page-frame`}>
      <Link to={product.type === "game" ? "/games" : "/software"} className="back-link"><ArrowLeft size={16} />Back to {product.type === "game" ? "Games" : "Software"}</Link>
      <header className="product-page-heading">
        <span className="eyebrow">{product.type === "game" ? "PC game" : "PC software"} <i /> {category}</span>
        <div className="product-page-heading__title">{product.iconUrl && <img src={product.iconUrl} alt={`${product.name} icon`} />}
          <h1>{product.name}</h1>
        </div>
        <p>By {product.developer}</p>
      </header>

      <div className="product-detail-grid">
        <div className="product-detail-main">
          <div className="detail-artwork"><ProductArtwork product={product} variant="feature" /></div>
          <section className="product-description">
            <span className="eyebrow">About this listing</span>
            <h2>{product.type === "game" ? "About the game" : "About the software"}</h2>
            <p>{product.detailedDescription}</p>
          </section>
          {product.screenshots.length > 0 && <section className="product-gallery"><div><span className="eyebrow">From the publisher</span><h2>Screenshots</h2></div><div className="product-gallery__items">{product.screenshots.map((image, index) => <img key={image} src={image} alt={`${product.name} screenshot ${index + 1}`} loading="lazy" />)}</div></section>}
        </div>

        <aside className="product-detail-side" aria-label="Product information">
          <div className="detail-price"><span>{priceLabel(product)}</span><small>{gumroadCheckoutUrl ? "Checkout and paid delivery are handled by the publisher on Gumroad." : product.price.kind === "free" ? "Private files are provided through an authorized temporary download." : product.price.kind === "paid" ? "The publisher’s checkout link is currently unavailable." : "This listing does not currently have a Softish checkout or download."}</small></div>
          {product.price.kind === "paid" && gumroadCheckoutUrl && <>
            <a className="button button--primary button--wide" href={gumroadCheckoutUrl} target="_blank" rel="noopener noreferrer">Continue to Gumroad <ArrowUpRight size={16} /></a>
            <GumroadAttribution />
            <p className="payment-legal-note">You’ll complete the purchase and receive the download through Gumroad. Softish does not receive payment data, verify the transaction, create a purchase entitlement, or deliver this paid file. Gumroad displays the current price and available payment methods.</p>
          </>}
          {product.price.kind === "paid" && !gumroadCheckoutUrl && <p className="form-alert form-alert--error" role="status">A valid Gumroad checkout link is not available for this listing. Contact the publisher.</p>}
          {product.price.kind === "free" && product.distributionType === "softish-hosted" && <section className="product-downloads" aria-labelledby="product-downloads-title">
            <div className="product-downloads__heading"><div><span className="eyebrow">Choose a package</span><h2 id="product-downloads-title">Downloads</h2></div><ArrowDownToLine size={19} aria-hidden="true" /></div>
            <p className="product-downloads__intro">Pick the file for your operating system. Each link is authorized when you request it and expires shortly afterward.</p>
            {downloadChannels.length > 1 && <label className="product-download-channel">Release channel<select aria-label="Release channel" value={activeDownloadChannel?.name ?? selectedChannel} onChange={(event) => setSelectedChannel(event.target.value)}>{downloadChannels.map((entry) => <option key={entry.name} value={entry.name}>{entry.name} · v{entry.version}</option>)}</select></label>}
            {activeDownloadChannel?.releaseNotes && <p className="product-release-notes"><strong>v{activeDownloadChannel.version}</strong> · {activeDownloadChannel.releaseNotes}</p>}
            {downloadFilesLoading && <p className="product-downloads__state" role="status"><LoaderCircle size={15} className="spin" /> Checking available files…</p>}
            {downloadFilesError && <p className="form-alert form-alert--error" role="alert">{downloadFilesError}</p>}
            {!downloadFilesLoading && !downloadFilesError && downloadFiles.length === 0 && <p className="product-downloads__state">The publisher has not attached a downloadable package.</p>}
            {downloadFiles.length > 0 && <ul className="product-downloads__list">
              {downloadFiles.map((file) => <li key={file.id} className="product-download-file">
                <div className="product-download-file__details"><strong>{file.filename}</strong><span>{file.supportedSystems.join(" · ")} · {fileSize(file.bytes)}</span></div>
                <button className="button button--outline button--small" type="button" disabled={downloadingFileId !== null} onClick={() => void downloadFile(file.id, activeDownloadChannel?.releaseId)}>
                  {downloadingFileId === file.id ? <LoaderCircle size={15} className="spin" /> : <ArrowDownToLine size={15} />}
                  {downloadingFileId === file.id ? "Preparing…" : "Download"}
                </button>
              </li>)}
            </ul>}
            {activeDownloadChannel?.patches.length ? <section className="product-incremental-updates"><span className="eyebrow">Smaller update downloads</span><h3>Incremental updates</h3><p>These Butler/Wharf patches update an existing install from the listed source version. Use the full package above for a first install or recovery.</p>{activeDownloadChannel.patches.map((patch) => <article key={`${patch.fromVersion}-${patch.toVersion}`} className="product-incremental-patch"><div><strong>v{patch.fromVersion} → v{patch.toVersion}</strong><span>Download both files, then apply them with Butler.</span></div><div className="product-incremental-patch__actions"><button className="button button--outline button--small" type="button" disabled={downloadingFileId !== null} onClick={() => void downloadFile(patch.patchFile.id, patch.releaseId, "patch")}>Download .pwr</button><button className="button button--outline button--small" type="button" disabled={downloadingFileId !== null} onClick={() => void downloadFile(patch.signatureFile.id, patch.releaseId, "signature")}>Download .sig</button></div></article>)}<details className="product-patch-instructions"><summary>How to apply a patch</summary><p>Install <a href="https://itch.io/docs/butler/installing.html" target="_blank" rel="noopener noreferrer">Butler</a>, then run this from a terminal. Replace the filenames and installed folder with the items you downloaded:</p><pre><code>butler apply --staging-dir .softish-update-temp --signature update.pwr.sig update.pwr installed-game-folder</code></pre><p>Only apply a patch to the source version shown above. Butler checks the target build signature.</p></details></section> : null}
            {downloadError && <p className="form-alert form-alert--error" role="alert">{downloadError}</p>}
          </section>}
          <button className={`button button--outline button--wide ${saved ? "is-saved" : ""}`} type="button" onClick={() => void toggle(product.id)} aria-pressed={saved}>
            <Heart size={17} fill={saved ? "currentColor" : "none"} />{saved ? "Saved to wishlist" : "Add to wishlist"}
          </button>
          {wishlistError && <p className="form-alert form-alert--error" role="alert">Wishlist could not be updated: {wishlistError}</p>}
          <div className="distribution-note"><span className="distribution-mark"><ExternalLink size={18} /></span><div><strong>{product.distributionType === "external-checkout" ? "Publisher checkout and delivery" : product.distributionType === "softish-hosted" ? "Private Softish distribution" : "Store listing only"}</strong><p>{product.distributionType === "external-checkout" ? "The publisher’s Gumroad page handles payment, receipts and paid download delivery. Softish does not synchronize purchase history." : product.distributionType === "softish-hosted" ? "Product files stay private. A short-lived link is created only after authorized access. Softish checks file format and integrity metadata, but does not scan files for malware; only install software from publishers you trust." : "Softish does not host or offer customer downloads for this listing."}</p></div></div>
          <dl className="product-facts">
            <div><dt>Publisher</dt><dd>{product.developer}</dd></div>
            <div><dt>Category</dt><dd>{category}</dd></div>
            <div><dt>Operating systems</dt><dd>{product.operatingSystems.join(", ") || "Not provided"}</dd></div>
            <div><dt>Version</dt><dd>{product.version || "Not provided"}</dd></div>
            <div><dt>License</dt><dd>{product.license} · {licenseLabel(product)}</dd></div>
            {product.systemRequirements && <div><dt>System requirements</dt><dd>{product.systemRequirements}</dd></div>}
            <div><dt>Added</dt><dd><time dateTime={product.dateAdded}>{new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(product.dateAdded))}</time></dd></div>
          </dl>
          {product.officialWebsite && <a className="official-site-link" href={product.officialWebsite} target="_blank" rel="noreferrer">Visit publisher website <ArrowUpRight size={16} /></a>}
          <p className="detail-caveat">Details and file format are checked against Softish’s listing requirements. Publishers remain responsible for their products and distribution rights; Softish does not malware-scan submitted files.</p>
        </aside>
      </div>
    </main>
  );
}
