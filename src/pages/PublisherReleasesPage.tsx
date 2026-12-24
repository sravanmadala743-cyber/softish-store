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
  return "The release could not be completed. Please try again.";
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
      setError(productError?.message ?? "Release channels currently support free Softish-hosted listings. Gumroad sellers manage customer files and updates on Gumroad.");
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
        setError(kind === "distribution" ? `${file.name}: choose an installer or archive (.exe, .msi, .zip, .7z, .rar, .msix).` : `${file.name}: Butler updates use a .pwr patch and a .sig signature.`);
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
      setError("Upload at least one full release package. Patch files are optional and do not replace the full release.");
      return;
    }
    const pwr = patchArtifacts.find((item) => item.file.name.toLowerCase().endsWith(".pwr"));
    const signature = patchArtifacts.find((item) => item.file.name.toLowerCase().endsWith(".sig"));
    if ((pwr || signature) && (!pwr || !signature || !fromReleaseId)) {
      setError("For an incremental update, choose an earlier release and upload both the Butler .pwr patch and matching .sig file.");
      return;
    }
    if (patchArtifacts.length > 2) {
      setError("Choose one Butler .pwr patch and one .sig file for this release.");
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
  if (!product) return <main className="publisher-release-page page-frame"><Link className="back-link" to="/publisher"><ArrowLeft size={15} /> Publisher dashboard</Link><span className="eyebrow eyebrow--rule">Release management</span><h1>Product unavailable.</h1><p>{error || "This product could not be loaded."}</p></main>;

  return <main className="publisher-release-page page-frame">
    <Link className="back-link" to="/publisher"><ArrowLeft size={15} /> Publisher dashboard</Link>
    <header className="publisher-release-heading"><span className="eyebrow eyebrow--rule">Publisher workspace · release management</span><h1>{product.name}</h1><p>Publish versioned builds to stable or preview channels. Each release keeps its own package list and history.</p></header>
    {error && <p className="form-alert form-alert--error" role="alert">{error}</p>}
    {notice && <p className="form-alert form-alert--success" role="status"><Check size={15} /> {notice}</p>}
    <div className="publisher-release-layout">
      <form className="publisher-release-form" onSubmit={(event) => void publishRelease(event)}>
        <div className="form-section-heading"><span className="eyebrow">New release</span><h2>Publish a build</h2><p>Upload a complete release first. An incremental patch is an optional update path for compatible Butler clients.</p></div>
        <div className="form-grid">
          <label>Channel<select value={channel} onChange={(event) => { setChannel(event.target.value); setFromReleaseId(""); }}><option value="stable">stable · recommended release</option><option value="beta">beta · preview release</option></select><small>Stable and beta are separate histories. Beta does not replace stable.</small></label>
          <label>Version<input required maxLength={80} value={version} onChange={(event) => setVersion(event.target.value)} placeholder="1.2.0" /></label>
          <label className="form-grid__full">Release notes<textarea rows={4} maxLength={12000} value={releaseNotes} onChange={(event) => setReleaseNotes(event.target.value)} placeholder="What changed in this build?" /></label>
        </div>
        <div className="release-upload-section"><div><span className="eyebrow">Full release packages</span><h3>Upload the complete build</h3><p>Choose one or more installers or archives. This remains the reliable first-install and recovery download.</p></div><label className="button button--outline button--small release-file-picker"><Plus size={15} /> Add build files<input type="file" multiple accept=".exe,.msi,.zip,.7z,.rar,.msix" onChange={(event) => addFiles(event, "distribution")} /></label></div>
        <div className="release-upload-section release-upload-section--patch"><div><span className="eyebrow">Optional incremental update</span><h3>Attach a Butler patch</h3><p>Generate the matching patch and signature locally with Butler. Softish stores and authorizes the pair; buyers apply it with Butler or a compatible Wharf client.</p><details className="publisher-butler-help"><summary>Generate the patch pair</summary><p>Install <a href="https://itch.io/docs/butler/installing.html" target="_blank" rel="noopener noreferrer">Butler</a>. From a terminal, diff the source build against the new build:</p><pre><code>butler diff old-build/ new-build/ update.pwr</code></pre><p>Upload both <code>update.pwr</code> and the generated <code>update.pwr.sig</code>, and choose the same source version below. Keep a complete package in this release for first installs.</p><a href="https://itch.io/docs/butler/offline.html" target="_blank" rel="noopener noreferrer">Official Butler patch guide <ArrowRight size={13} /></a></details></div><div className="release-patch-fields"><label>Patch source release<select value={fromReleaseId} onChange={(event) => setFromReleaseId(event.target.value)}><option value="">Choose an earlier {channel} release</option>{previousReleases.map((release) => <option key={release.id} value={release.id}>v{release.version} · {dateLabel(release.published_at)}</option>)}</select></label><label className="button button--outline button--small release-file-picker"><UploadCloud size={15} /> Add .pwr and .sig<input type="file" multiple accept=".pwr,.sig" onChange={(event) => addFiles(event, "patch")} /></label></div></div>
        {queue.length > 0 && <ul className="release-artifact-list">{queue.map((item) => <li key={item.id}><span className="release-artifact-icon"><FileArchive size={17} /></span><span className="release-artifact-copy"><strong>{item.file.name}</strong><small>{item.kind === "patch" ? `Butler ${item.file.name.toLowerCase().endsWith(".pwr") ? "patch" : "signature"}` : `Full package · ${product.operating_systems.join(" · ")}`} · {sizeLabel(item.file.size)}</small>{item.state === "uploading" && <span className="release-progress"><i style={{ width: `${item.progress}%` }} /></span>}{item.error && <small className="release-artifact-error">{item.error}</small>}</span><span className={`release-artifact-status release-artifact-status--${item.state}`}>{item.state === "complete" ? "Uploaded" : item.state === "uploading" ? `${item.progress}%` : item.state === "error" ? "Retry on publish" : "Ready"}</span><button type="button" className="icon-button" aria-label={`Remove ${item.file.name}`} onClick={() => void removeArtifact(item)} disabled={busy}><Trash2 size={15} /></button></li>)}</ul>}
        <p className="release-size-note">Per file up to {sizeLabel(MAX_B2_FILE_BYTES)} · up to {sizeLabel(MAX_B2_SUBMISSION_BYTES)} in this release upload.</p>
        <div className="publisher-release-actions"><button className="button button--primary" type="submit" disabled={busy || !version.trim()}>{busy ? <><LoaderCircle size={16} className="spin" /> Uploading and publishing…</> : <>Publish release <ArrowRight size={16} /></>}</button></div>
      </form>
      <aside className="publisher-release-history"><div className="form-section-heading"><span className="eyebrow">Published history</span><h2>Channels and versions</h2></div>{releases.length ? <ol>{releases.map((release) => <li key={release.id}><div><span className="release-channel-label">{release.channel}</span><strong>Version {release.version}</strong>{release.release_notes && <p>{release.release_notes}</p>}<time dateTime={release.published_at}>{dateLabel(release.published_at)}</time></div></li>)}</ol> : <p className="publisher-empty__copy">The first stable release will appear here.</p>}</aside>
    </div>
  </main>;
}
