import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, Check, FileArchive, LoaderCircle, Plus, Trash2, UploadCloud } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { useAuth } from "../state/authContext";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { supabase } from "../lib/supabase";
import { B2UploadError, deleteB2File, MAX_B2_FILE_BYTES, MAX_B2_SUBMISSION_BYTES, resumeOrStartB2Upload } from "../lib/b2Uploads";

const BUILD_EXTENSIONS = new Set(["exe", "msi", "zip", "7z", "rar", "msix"]);

type ProductRelease = {
  id: string;
  channel: string;
  version: string;
  release_notes: string;
  published_at: string;
};

type PublisherProduct = {
  id: string;
  name: string;
  submission_id: string;
  version: string;
  operating_systems: string[];
  pricing_status: "free" | "paid" | "unlisted";
};

type QueuedArtifact = {
  id: string;
  file: File;
  kind: "distribution" | "patch";
  fileId?: string;
  state: "queued" | "uploading" | "complete" | "error";
  progress: number;
  error?: string;
};

function sizeLabel(bytes: number) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GiB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KiB`;
}

function dateLabel(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function errorLabel(error: unknown) {
  if (error instanceof B2UploadError) return error.message;
  if (error instanceof Error) return error.message;
  return "That release didn’t go through. Try again in a moment.";
}

export function PublisherReleasesPage() {
  const { productId = "" } = useParams();
  const { user } = useAuth();
  const [product, setProduct] = useState<PublisherProduct | null>(null);
  const [releases, setReleases] = useState<ProductRelease[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [channel, setChannel] = useState("stable");
  const [version, setVersion] = useState("");
  const [releaseNotes, setReleaseNotes] = useState("");
  const [fromReleaseId, setFromReleaseId] = useState("");
  const [queue, setQueue] = useState<QueuedArtifact[]>([]);
  useDocumentTitle(product ? `Releases · ${product.name}` : "Publisher releases");

  const refresh = useCallback(async () => {
    if (!supabase || !user || !productId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    const { data: productRow, error: productError } = await supabase.from("products")
      .select("id,name,submission_id,version,operating_systems,pricing_status")
      .eq("id", productId).eq("owner_id", user.id).eq("status", "active").eq("pricing_status", "free").maybeSingle();
    if (productError || !productRow) {
      setProduct(null);
      setReleases([]);
      setError(productError?.message ?? "Release channels are available for free downloads hosted on Softish. If you sell through Gumroad, manage customer files and updates there.");
      setLoading(false);
      return;
    }
    const { data: releaseRows, error: releaseError } = await supabase.from("product_releases")
      .select("id,channel,version,release_notes,published_at")
      .eq("product_id", productId).order("published_at", { ascending: false });
    setProduct(productRow as PublisherProduct);
    setReleases((releaseRows ?? []) as ProductRelease[]);
    if (releaseError) setError(releaseError.message);
    setVersion(productRow.version);
    setLoading(false);
  }, [productId, user]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => { if (active) void refresh(); });
    return () => { active = false; };
  }, [refresh]);

  const previousReleases = releases.filter((release) => release.channel === channel);
  const queuedBytes = queue.reduce((sum, item) => sum + item.file.size, 0);

  function addFiles(event: ChangeEvent<HTMLInputElement>, kind: "distribution" | "patch") {
    setError("");
    const chosen = Array.from(event.currentTarget.files ?? []);
    const accepted: QueuedArtifact[] = [];
    for (const file of chosen) {
      const extension = file.name.split(".").at(-1)?.toLowerCase() ?? "";
      const validType = kind === "distribution" ? BUILD_EXTENSIONS.has(extension) : extension === "pwr" || extension === "sig";
      if (!validType) {
        setError(kind === "distribution" ? `${file.name}: choose an installer or archive (.exe, .msi, .zip, .7z, .rar or .msix).` : `${file.name}: a Butler update needs both a .pwr patch and its .sig signature.`);
        continue;
      }
      if (file.size < 1 || file.size > MAX_B2_FILE_BYTES) {
        setError(`${file.name}: the file must be no larger than ${sizeLabel(MAX_B2_FILE_BYTES)}.`);
        continue;
      }
      if (queue.some((item) => item.file.name.toLowerCase() === file.name.toLowerCase())
        || accepted.some((item) => item.file.name.toLowerCase() === file.name.toLowerCase())) {
        setError(`${file.name}: choose each release filename only once.`);
        continue;
      }
      accepted.push({ id: crypto.randomUUID(), file, kind, state: "queued", progress: 0 });
    }
    if (queuedBytes + accepted.reduce((sum, item) => sum + item.file.size, 0) > MAX_B2_SUBMISSION_BYTES) {
      setError(`A release can include up to ${sizeLabel(MAX_B2_SUBMISSION_BYTES)} of files.`);
    } else {
      setQueue((current) => [...current, ...accepted]);
    }
    event.currentTarget.value = "";
  }

  async function removeArtifact(item: QueuedArtifact) {
    setError("");
    if (item.fileId) {
      try {
        await deleteB2File(item.fileId);
      } catch (deleteError) {
        setError(errorLabel(deleteError));
        return;
      }
    }
    setQueue((current) => current.filter((row) => row.id !== item.id));
  }

  async function uploadArtifact(item: QueuedArtifact, submissionId: string) {
    if (item.fileId) return item.fileId;
    setQueue((current) => current.map((row) => row.id === item.id ? { ...row, state: "uploading", progress: 0, error: undefined } : row));
    try {
      const uploaded = await resumeOrStartB2Upload({
        file: item.file,
        submissionId,
        fileKind: item.kind,
        supportedSystems: item.kind === "distribution" ? product?.operating_systems ?? [] : [],
        onSession: () => undefined,
        onProgress: (progress) => setQueue((current) => current.map((row) => row.id === item.id ? { ...row, progress } : row)),
      });
      setQueue((current) => current.map((row) => row.id === item.id ? { ...row, fileId: uploaded.fileId, state: "complete", progress: 100 } : row));
      return uploaded.fileId;
    } catch (uploadError) {
      const message = errorLabel(uploadError);
      setQueue((current) => current.map((row) => row.id === item.id ? { ...row, state: "error", error: message } : row));
      throw uploadError;
    }
  }

  async function publishRelease(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !product) return;
    setError("");
    setNotice("");
    const buildArtifacts = queue.filter((item) => item.kind === "distribution");
    const patchArtifacts = queue.filter((item) => item.kind === "patch");
    if (!buildArtifacts.length) {
      setError("Add at least one complete installer or archive. A patch is optional and can’t replace the full release.");
      return;
    }
    const pwr = patchArtifacts.find((item) => item.file.name.toLowerCase().endsWith(".pwr"));
    const signature = patchArtifacts.find((item) => item.file.name.toLowerCase().endsWith(".sig"));
    if ((pwr || signature) && (!pwr || !signature || !fromReleaseId)) {
      setError("To add a patch, choose an earlier release and include its matching Butler .pwr and .sig files.");
      return;
    }
    if (patchArtifacts.length > 2) {
      setError("Choose one Butler .pwr patch and its .sig file.");
      return;
    }
    setBusy(true);
    try {
      const fileIds: string[] = [];
      for (const item of buildArtifacts) fileIds.push(await uploadArtifact(item, product.submission_id));
      const patchFileId = pwr ? await uploadArtifact(pwr, product.submission_id) : null;
      const signatureFileId = signature ? await uploadArtifact(signature, product.submission_id) : null;
      const { data, error: publishError } = await supabase.functions.invoke("publish-product-release", {
        body: { productId: product.id, channel, version: version.trim(), releaseNotes, fileIds, fromReleaseId: pwr ? fromReleaseId : null,
          patchFileId, signatureFileId },
      });
      if (publishError) throw publishError;
      if (data?.error) throw new Error(data.error);
      setQueue([]);
      setReleaseNotes("");
      setFromReleaseId("");
      setNotice(`Version ${version.trim()} is now live on the ${channel} channel.`);
      await refresh();
    } catch (publishError) {
      setError(errorLabel(publishError));
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <main className="publisher-release-page page-frame"><div className="loading-state"><LoaderCircle className="spin" /> Loading release history…</div></main>;
  if (!product) return <main className="publisher-release-page page-frame"><Link className="back-link" to="/publisher"><ArrowLeft size={15} /> Publisher dashboard</Link><span className="eyebrow eyebrow--rule">Releases</span><h1>We can’t open this product.</h1><p>{error || "The product details didn’t load."}</p></main>;

  return <main className="publisher-release-page page-frame">
    <Link className="back-link" to="/publisher"><ArrowLeft size={15} /> Publisher dashboard</Link>
    <header className="publisher-release-heading"><span className="eyebrow eyebrow--rule">Manage releases</span><h1>{product.name}</h1><p>Publish a new version to the stable or beta channel. Each channel keeps its own files and release history.</p></header>
    {error && <p className="form-alert form-alert--error" role="alert">{error}</p>}
    {notice && <p className="form-alert form-alert--success" role="status"><Check size={15} /> {notice}</p>}
    <div className="publisher-release-layout">
      <form className="publisher-release-form" onSubmit={(event) => void publishRelease(event)}>
        <div className="form-section-heading"><span className="eyebrow">New release</span><h2>Upload a version</h2><p>Start with the full installer or archive. If you use Butler, you can also add a smaller update patch.</p></div>
        <div className="form-grid">
          <label>Release channel<select value={channel} onChange={(event) => { setChannel(event.target.value); setFromReleaseId(""); }}><option value="stable">Stable · main release</option><option value="beta">Beta · preview</option></select><small>Beta releases have a separate history and won’t replace stable.</small></label>
          <label>Version<input required maxLength={80} value={version} onChange={(event) => setVersion(event.target.value)} placeholder="1.2.0" /></label>
          <label className="form-grid__full">Release notes<textarea rows={4} maxLength={12000} value={releaseNotes} onChange={(event) => setReleaseNotes(event.target.value)} placeholder="What changed in this build?" /></label>
        </div>
        <div className="release-upload-section"><div><span className="eyebrow">Full release files</span><h3>Add the complete build</h3><p>Choose one or more installers or archives. Buyers use these for a fresh install or if they need to reinstall.</p></div><label className="button button--outline button--small release-file-picker"><Plus size={15} /> Add build files<input type="file" multiple accept=".exe,.msi,.zip,.7z,.rar,.msix" onChange={(event) => addFiles(event, "distribution")} /></label></div>
        <div className="release-upload-section release-upload-section--patch"><div><span className="eyebrow">Optional smaller update</span><h3>Add a Butler patch</h3><p>Make the patch and signature with Butler on your computer. Softish stores the pair and checks download access; buyers apply the patch with Butler or a compatible Wharf client.</p><details className="publisher-butler-help"><summary>How to make a patch</summary><p>Install <a href="https://itch.io/docs/butler/installing.html" target="_blank" rel="noopener noreferrer">Butler</a>. In a terminal, compare the older build with the new one:</p><pre><code>butler diff old-build/ new-build/ update.pwr</code></pre><p>Upload <code>update.pwr</code> and its <code>update.pwr.sig</code> file, then choose the same source version below. Keep a full package in this release for first-time installs.</p><a href="https://itch.io/docs/butler/offline.html" target="_blank" rel="noopener noreferrer">Butler’s patch guide <ArrowRight size={13} /></a></details></div><div className="release-patch-fields"><label>Patch starts from<select value={fromReleaseId} onChange={(event) => setFromReleaseId(event.target.value)}><option value="">Choose an earlier {channel} release</option>{previousReleases.map((release) => <option key={release.id} value={release.id}>v{release.version} · {dateLabel(release.published_at)}</option>)}</select></label><label className="button button--outline button--small release-file-picker"><UploadCloud size={15} /> Add .pwr and .sig<input type="file" multiple accept=".pwr,.sig" onChange={(event) => addFiles(event, "patch")} /></label></div></div>
        {queue.length > 0 && <ul className="release-artifact-list">{queue.map((item) => <li key={item.id}><span className="release-artifact-icon"><FileArchive size={17} /></span><span className="release-artifact-copy"><strong>{item.file.name}</strong><small>{item.kind === "patch" ? `Butler ${item.file.name.toLowerCase().endsWith(".pwr") ? "patch" : "signature"}` : `Full package · ${product.operating_systems.join(" · ")}`} · {sizeLabel(item.file.size)}</small>{item.state === "uploading" && <span className="release-progress"><i style={{ width: `${item.progress}%` }} /></span>}{item.error && <small className="release-artifact-error">{item.error}</small>}</span><span className={`release-artifact-status release-artifact-status--${item.state}`}>{item.state === "complete" ? "Uploaded" : item.state === "uploading" ? `${item.progress}%` : item.state === "error" ? "Retry on publish" : "Ready"}</span><button type="button" className="icon-button" aria-label={`Remove ${item.file.name}`} onClick={() => void removeArtifact(item)} disabled={busy}><Trash2 size={15} /></button></li>)}</ul>}
        <p className="release-size-note">Up to {sizeLabel(MAX_B2_FILE_BYTES)} per file and {sizeLabel(MAX_B2_SUBMISSION_BYTES)} across this release.</p>
        <div className="publisher-release-actions"><button className="button button--primary" type="submit" disabled={busy || !version.trim()}>{busy ? <><LoaderCircle size={16} className="spin" /> Sending your release…</> : <>Publish this version <ArrowRight size={16} /></>}</button></div>
      </form>
      <aside className="publisher-release-history"><div className="form-section-heading"><span className="eyebrow">Release history</span><h2>Versions so far</h2></div>{releases.length ? <ol>{releases.map((release) => <li key={release.id}><div><span className="release-channel-label">{release.channel}</span><strong>Version {release.version}</strong>{release.release_notes && <p>{release.release_notes}</p>}<time dateTime={release.published_at}>{dateLabel(release.published_at)}</time></div></li>)}</ol> : <p className="publisher-empty__copy">Your first stable version will show up here.</p>}</aside>
    </div>
  </main>;
}
