import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, Check, FileArchive, LoaderCircle, Plus, Trash2, UploadCloud } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { useAuth } from "../state/authContext";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { supabase } from "../lib/supabase";
import { scanPrivateFile } from "../lib/privateScanning";
import { B2UploadError, deleteB2File, MAX_B2_FILE_BYTES, MAX_B2_SUBMISSION_BYTES, resumeOrStartB2Upload } from "../lib/b2Uploads";

const BUILD_EXTENSIONS = new Set(["exe", "msi", "zip", "7z", "rar", "msix"]);

type ProductRelease = {
  id: string;
  channel: string;
  version: string;
  release_notes: string;
  published_at: string;
};

type PendingReleaseScan = {
  id: string;
  channel: string;
  version: string;
  status: "pending_scan" | "rejected" | "error";
  rejection_reason: string | null;
  file_ids: string[];
  patch_file_id: string | null;
  signature_file_id: string | null;
  created_at: string;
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
  state: "queued" | "uploading" | "scanning" | "complete" | "error";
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
  const [pendingReleaseScans, setPendingReleaseScans] = useState<PendingReleaseScan[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [channel, setChannel] = useState("stable");
  const [version, setVersion] = useState("");
  const [releaseNotes, setReleaseNotes] = useState("");
  const [fromReleaseId, setFromReleaseId] = useState("");
  const [queue, setQueue] = useState<QueuedArtifact[]>([]);
  const [scanConsentConfirmed, setScanConsentConfirmed] = useState(false);
  const [scannerReady, setScannerReady] = useState(false);
  const [scannerStatusLoading, setScannerStatusLoading] = useState(Boolean(supabase));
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
      setPendingReleaseScans([]);
      setError(productError?.message ?? "Release channels currently support free Softish-hosted listings. Gumroad sellers manage customer files and updates on Gumroad.");
      setLoading(false);
      return;
    }
    const [{ data: releaseRows, error: releaseError }, { data: pendingRows, error: pendingError }] = await Promise.all([
      supabase.from("product_releases")
      .select("id,channel,version,release_notes,published_at")
      .eq("product_id", productId).order("published_at", { ascending: false }),
      supabase.from("product_release_scan_jobs")
        .select("id,channel,version,status,rejection_reason,file_ids,patch_file_id,signature_file_id,created_at")
        .eq("product_id", productId).in("status", ["pending_scan", "rejected", "error"]).order("created_at", { ascending: false }),
    ]);
    setProduct(productRow as PublisherProduct);
    setReleases((releaseRows ?? []) as ProductRelease[]);
    setPendingReleaseScans((pendingRows ?? []) as PendingReleaseScan[]);
    if (releaseError) setError(releaseError.message);
    if (pendingError) setError(pendingError.message);
    setVersion(productRow.version);
    setLoading(false);
  }, [productId, user]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => { if (active) void refresh(); });
    return () => { active = false; };
  }, [refresh]);

  useEffect(() => {
    let active = true;
    if (!supabase) return () => { active = false; };
    void supabase.functions.invoke("scan-service-status", { body: {} }).then(({ data, error: scanError }) => {
      if (active) setScannerReady(!scanError && data?.ready === true);
    }).catch(() => { if (active) setScannerReady(false); }).finally(() => { if (active) setScannerStatusLoading(false); });
    return () => { active = false; };
  }, []);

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

  async function retryPendingReleaseScan(job: PendingReleaseScan) {
    if (!supabase) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const ids = [...new Set([...job.file_ids, job.patch_file_id, job.signature_file_id].filter((id): id is string => Boolean(id)))];
      for (const fileId of ids) await scanPrivateFile(fileId, { retryScan: true, consentConfirmed: true });
      const { data, error } = await supabase.functions.invoke("publish-product-release", { body: { action: "retry-scan-job", jobId: job.id } });
      if (error) throw error;
      if (data?.error) throw new Error(String(data.error));
      setNotice(`Version ${job.version} is back in the private scan queue. It will appear in release history after every file passes screening.`);
      await refresh();
    } catch (retryError) {
      setError(errorLabel(retryError));
    } finally {
      setBusy(false);
    }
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
    if (!scannerReady) { setError("Private screening is not configured. No release files were uploaded or published."); return; }
    if (!scanConsentConfirmed) { setError("Confirm that release files will be screened through a temporary GitHub Actions runner."); return; }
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
      const scanIds = [...fileIds, ...(patchFileId ? [patchFileId] : []), ...(signatureFileId ? [signatureFileId] : [])];
      for (const fileId of scanIds) {
        const row = queue.find((item) => item.fileId === fileId);
        if (row) setQueue((current) => current.map((item) => item.id === row.id ? { ...item, state: "scanning", progress: 100 } : item));
        await scanPrivateFile(fileId, { consentConfirmed: true });
      }
      const { data, error: publishError } = await supabase.functions.invoke("publish-product-release", {
        body: { productId: product.id, channel, version: version.trim(), releaseNotes, fileIds, fromReleaseId: pwr ? fromReleaseId : null,
          patchFileId, signatureFileId },
      });
      if (publishError) throw publishError;
      if (data?.error) throw new Error(data.error);
      setQueue([]);
      setScanConsentConfirmed(false);
      setReleaseNotes("");
      setFromReleaseId("");
      setNotice(data?.status === "pending_scan"
        ? `Version ${version.trim()} is queued for private screening. A scan may take five minutes or longer to start; it will appear in release history after every file passes.`
        : `Version ${version.trim()} is now live on the ${channel} channel.`);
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
        {!scannerStatusLoading && !scannerReady && <p className="form-alert form-alert--error" role="status">The private scan queue is not configured. Upload and publication are paused.</p>}
        <div className="release-upload-section"><div><span className="eyebrow">Full release packages</span><h3>Upload the complete build</h3><p>Choose one or more installers or archives. This remains the reliable first-install and recovery download.</p></div><label className={`button button--outline button--small release-file-picker${!scannerReady || scannerStatusLoading ? " is-disabled" : ""}`}><Plus size={15} /> Add build files<input type="file" multiple accept=".exe,.msi,.zip,.7z,.rar,.msix" disabled={!scannerReady || scannerStatusLoading || busy} onChange={(event) => addFiles(event, "distribution")} /></label></div>
        <div className="release-upload-section release-upload-section--patch"><div><span className="eyebrow">Optional incremental update</span><h3>Attach a Butler patch</h3><p>Generate the matching patch and signature locally with Butler. Softish stores and authorizes the pair; buyers apply it with Butler or a compatible Wharf client.</p><details className="publisher-butler-help"><summary>Generate the patch pair</summary><p>Install <a href="https://itch.io/docs/butler/installing.html" target="_blank" rel="noopener noreferrer">Butler</a>. From a terminal, diff the source build against the new build:</p><pre><code>butler diff old-build/ new-build/ update.pwr</code></pre><p>Upload both <code>update.pwr</code> and the generated <code>update.pwr.sig</code>, and choose the same source version below. Keep a complete package in this release for first installs.</p><a href="https://itch.io/docs/butler/offline.html" target="_blank" rel="noopener noreferrer">Official Butler patch guide <ArrowRight size={13} /></a></details></div><div className="release-patch-fields"><label>Patch source release<select value={fromReleaseId} onChange={(event) => setFromReleaseId(event.target.value)}><option value="">Choose an earlier {channel} release</option>{previousReleases.map((release) => <option key={release.id} value={release.id}>v{release.version} · {dateLabel(release.published_at)}</option>)}</select></label><label className={`button button--outline button--small release-file-picker${!scannerReady || scannerStatusLoading ? " is-disabled" : ""}`}><UploadCloud size={15} /> Add .pwr and .sig<input type="file" multiple accept=".pwr,.sig" disabled={!scannerReady || scannerStatusLoading || busy} onChange={(event) => addFiles(event, "patch")} /></label></div></div>
        {queue.length > 0 && <ul className="release-artifact-list">{queue.map((item) => <li key={item.id}><span className="release-artifact-icon"><FileArchive size={17} /></span><span className="release-artifact-copy"><strong>{item.file.name}</strong><small>{item.kind === "patch" ? `Butler ${item.file.name.toLowerCase().endsWith(".pwr") ? "patch" : "signature"}` : `Full package · ${product.operating_systems.join(" · ")}`} · {sizeLabel(item.file.size)}</small>{item.state === "uploading" && <span className="release-progress"><i style={{ width: `${item.progress}%` }} /></span>}{item.error && <small className="release-artifact-error">{item.error}</small>}</span><span className={`release-artifact-status release-artifact-status--${item.state}`}>{item.state === "complete" ? "Uploaded" : item.state === "uploading" ? `${item.progress}%` : item.state === "scanning" ? "Screening" : item.state === "error" ? "Retry on publish" : "Ready"}</span><button type="button" className="icon-button" aria-label={`Remove ${item.file.name}`} onClick={() => void removeArtifact(item)} disabled={busy}><Trash2 size={15} /></button></li>)}</ul>}
        <p className="release-size-note">Per file up to {sizeLabel(MAX_B2_FILE_BYTES)} · up to {sizeLabel(MAX_B2_SUBMISSION_BYTES)} in this release upload.</p>
        <label className="release-scan-consent"><input type="checkbox" checked={scanConsentConfirmed} onChange={(event) => setScanConsentConfirmed(event.target.checked)} /><span>Softish will send release files from private storage through a temporary GitHub Actions runner for ClamAV screening. Scans are queued and may take five minutes or longer to start. A clean result is not a guarantee that a file is safe.</span></label>
        <div className="publisher-release-actions"><button className="button button--primary" type="submit" disabled={busy || !version.trim() || !scannerReady || scannerStatusLoading || !scanConsentConfirmed}>{busy ? <><LoaderCircle size={16} className="spin" /> Uploading and queueing screening…</> : <>Publish release <ArrowRight size={16} /></>}</button></div>
      </form>
      <aside className="publisher-release-history">
        {pendingReleaseScans.length > 0 && <section className="publisher-pending-release"><div className="form-section-heading"><span className="eyebrow">Private screening</span><h2>Waiting to publish</h2><p>These builds stay private until each package has a clean scan.</p></div><ul className="publisher-pending-release__list">{pendingReleaseScans.map((job) => <li key={job.id}><div><span className="release-channel-label">{job.channel}</span><strong>Version {job.version}</strong><small>{job.status === "pending_scan" ? "Queued for private screening" : job.rejection_reason ?? "This release needs attention."}</small><time dateTime={job.created_at}>{dateLabel(job.created_at)}</time></div>{job.status !== "rejected" && <button className="button button--outline button--small" type="button" disabled={busy} onClick={() => void retryPendingReleaseScan(job)}>{job.status === "error" ? "Retry release" : "Retry screening"}</button>}</li>)}</ul></section>}
        <div className="form-section-heading"><span className="eyebrow">Published history</span><h2>Channels and versions</h2></div>{releases.length ? <ol>{releases.map((release) => <li key={release.id}><div><span className="release-channel-label">{release.channel}</span><strong>Version {release.version}</strong>{release.release_notes && <p>{release.release_notes}</p>}<time dateTime={release.published_at}>{dateLabel(release.published_at)}</time></div></li>)}</ol> : <p className="publisher-empty__copy">The first stable release will appear here.</p>}
      </aside>
    </div>
  </main>;
}
