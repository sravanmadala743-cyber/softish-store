import { useCallback, useEffect, useState, type FormEvent, type ChangeEvent } from "react";
import { ArrowRight, ArrowUpRight, ChevronDown, FileArchive, FileCheck2, FileWarning, Image as ImageIcon, LoaderCircle, LockKeyhole, Plus, ShieldCheck, Trash2, UploadCloud } from "lucide-react";
import * as tus from "tus-js-client";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "../state/authContext";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { supabase, supabaseUrl } from "../lib/supabase";
import { getAppPath } from "../lib/navigation";
import { normalizeGumroadProductUrl } from "../lib/externalCheckout";
import { scanPrivateFile } from "../lib/privateScanning";
import { gameGenres, softwareCategories, type ProductType } from "../data/products";
import { abortB2Upload, deleteB2File, getB2UploadStatus, listB2Uploads, MAX_B2_FILE_BYTES, MAX_B2_SUBMISSION_BYTES, B2UploadError, resumeOrStartB2Upload, type B2UploadSession, type B2UploadStatus } from "../lib/b2Uploads";

const MAX_LEGACY_FILE_SIZE = 50 * 1024 * 1024;
const MAX_BANNER_SIZE = 8 * 1024 * 1024;
const MAX_ICON_SIZE = 2 * 1024 * 1024;
const MAX_SCREENSHOTS = 8;
const LEGACY_SUBMISSION_SIZE = 200 * 1024 * 1024;
const ACCEPTED_EXTENSIONS = ["exe", "msi", "zip", "7z", "rar", "msix"];
const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "webp"];
const OPERATING_SYSTEMS = ["Windows", "macOS", "Linux"];
const LICENSE_OPTIONS = [
  ["open-source", "Open-source"], ["freeware", "Freeware"], ["free-commercial", "Free commercial"],
  ["paid-commercial", "Paid commercial"], ["unknown", "Other / not confirmed"],
] as const;
const RIGHTS_TEXT = "I confirm that I own or have permission to distribute all submitted files and associated intellectual property.";
const GUMROAD_RIGHTS_TEXT = "I control this Gumroad product page, have permission to sell this product there, and uploaded the same customer release to that Gumroad page.";

type SubmissionStatus = "draft" | "uploading" | "pending_review" | "under_review" | "approved" | "rejected" | "withdrawn";
type Submission = {
  id: string; owner_id: string; publisher_name: string; contact_email: string;
  product_name: string; product_type: ProductType; category: string; short_description: string;
  description: string; version: string; operating_systems: string[]; license: string;
  license_type: string; official_website: string | null; external_checkout_url: string | null; status: SubmissionStatus;
  pricing_status: "unlisted" | "free" | "paid"; price_amount_minor: number | null;
  rejection_reason: string | null; created_at: string; updated_at: string;
};
type ArtworkKind = "banner" | "icon" | "screenshot";
type FileKind = "distribution" | "patch" | ArtworkKind;
type SubmittedFile = {
  id: string; submission_id: string; original_filename: string; storage_path: string;
  storage_provider: "supabase" | "b2"; storage_etag: string | null;
  byte_size: number; content_type: string; sha256: string | null; supported_systems: string[]; safety_status: string;
  malware_scan_status: string; scan_engine_count: number | null; scan_detected_count: number | null;
  scan_engine_version: string | null; scan_started_at: string | null; scan_completed_at: string | null;
  created_at: string; file_kind: FileKind; previewUrl?: string;
};
type QueueItem = { id: string; file: File; kind: FileKind; supportedSystems: string[]; state: "queued" | "uploading" | "complete" | "error"; progress: number; error?: string; path?: string; sessionId?: string; fileId?: string; provider?: "supabase" | "b2" };
type SubmissionRecords = { submissions: Submission[]; files: SubmittedFile[]; error: string };
type ModerationLog = { id: string; action: string; reason: string | null; created_at: string; submission_id: string | null };
type ModerationRecords = { authorized: boolean; submissions: Submission[]; files: SubmittedFile[]; logs: ModerationLog[]; error: string };

function readableSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(bytes % 1024 ** 3 === 0 ? 0 : 1)} GiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function displayDate(date: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(date));
}

function statusLabel(status: SubmissionStatus) {
  if (status === "pending_review") return "Being checked";
  if (status === "under_review") return "Under review";
  return status.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function fileValidationLabel(file: SubmittedFile) {
  if (file.malware_scan_status === "clean" && file.safety_status === "scanned") return file.scan_engine_version?.startsWith("ClamAV ") ? "ClamAV screening passed · not a safety certificate" : "Legacy scan record · no safety guarantee";
  if (file.malware_scan_status === "infected") return "ClamAV flagged this file · kept private";
  if (file.malware_scan_status === "pending") return "Private ClamAV screening pending";
  if (file.malware_scan_status === "error") return "ClamAV screening incomplete · kept private";
  return "Format and metadata checked · screening not recorded";
}

function fileIntegrityLabel(file: SubmittedFile) {
  if (file.sha256) return `SHA-256 · ${file.sha256}`;
  if (file.storage_etag) return `B2 object ETag · ${file.storage_etag}`;
  return "No storage integrity detail available";
}

function fileKindLabel(kind: FileKind) {
  if (kind === "distribution") return "Distribution file";
  if (kind === "patch") return "Incremental patch";
  if (kind === "banner") return "Store banner";
  if (kind === "icon") return "Product icon";
  return "Screenshot";
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

async function functionErrorMessage(error: unknown) {
  if (error && typeof error === "object" && "context" in error) {
    const context = (error as { context?: unknown }).context;
    if (context instanceof Response) {
      try {
        const body: unknown = await context.clone().json();
        if (body && typeof body === "object" && "error" in body && typeof body.error === "string") return body.error;
      } catch { /* Keep the provider's message when no JSON error is available. */ }
    }
  }
  return errorMessage(error);
}

async function requestSubmissionRecords(userId: string): Promise<SubmissionRecords> {
  if (!supabase) throw new Error("Supabase is not configured.");
  const { data, error } = await supabase.from("product_submissions")
    .select("id,owner_id,publisher_name,contact_email,product_name,product_type,category,short_description,description,version,operating_systems,license,license_type,official_website,external_checkout_url,status,pricing_status,price_amount_minor,rejection_reason,created_at,updated_at")
    .eq("owner_id", userId).order("created_at", { ascending: false });
  if (error) throw error;
  const submissions = (data ?? []) as Submission[];
  if (!submissions.length) return { submissions, files: [], error: "" };
  const { data: fileData, error: fileError } = await supabase.from("submission_files")
    .select("id,submission_id,original_filename,storage_path,storage_provider,storage_etag,byte_size,content_type,sha256,supported_systems,safety_status,malware_scan_status,scan_engine_count,scan_detected_count,scan_engine_version,scan_started_at,scan_completed_at,created_at,file_kind")
    .in("submission_id", submissions.map((submission) => submission.id));
  return { submissions, files: (fileData ?? []) as SubmittedFile[], error: fileError?.message ?? "" };
}

async function requestModerationRecords(userId: string): Promise<ModerationRecords> {
  const client = supabase;
  if (!client) throw new Error("Supabase is not configured.");
  const { data: role, error: roleError } = await client.from("admin_roles").select("role").eq("user_id", userId).maybeSingle();
  if (roleError) return { authorized: false, submissions: [], files: [], logs: [], error: roleError.message };
  if (role?.role !== "admin") return { authorized: false, submissions: [], files: [], logs: [], error: "" };
  const { data, error: queryError } = await client.from("product_submissions")
    .select("id,owner_id,publisher_name,contact_email,product_name,product_type,category,short_description,description,version,operating_systems,license,license_type,official_website,external_checkout_url,status,pricing_status,price_amount_minor,rejection_reason,created_at,updated_at")
    .order("created_at", { ascending: false }).limit(100);
  if (queryError) return { authorized: true, submissions: [], files: [], logs: [], error: queryError.message };
  const submissions = (data ?? []) as Submission[];
  let files: SubmittedFile[] = [];
  let error = "";
  if (submissions.length) {
    const { data: fileRows, error: fileError } = await client.from("submission_files")
      .select("id,submission_id,original_filename,storage_path,storage_provider,storage_etag,byte_size,content_type,sha256,supported_systems,safety_status,malware_scan_status,scan_engine_count,scan_detected_count,scan_engine_version,scan_started_at,scan_completed_at,created_at,file_kind")
      .in("submission_id", submissions.map((submission) => submission.id));
    if (fileError) error = fileError.message;
    files = (fileRows ?? []) as SubmittedFile[];
    const artworkFiles = files.filter((file) => file.file_kind !== "distribution");
    const previews = await Promise.all(artworkFiles.map(async (file) => {
      const { data } = await client.storage.from("submission-quarantine").createSignedUrl(file.storage_path, 60);
      return [file.id, data?.signedUrl ?? ""] as const;
    }));
    const previewById = new Map(previews);
    files = files.map((file) => ({ ...file, previewUrl: previewById.get(file.id) || undefined }));
  }
  const { data: logRows, error: logError } = await client.from("moderation_logs")
    .select("id,action,reason,created_at,submission_id").order("created_at", { ascending: false }).limit(30);
  if (logError && !error) error = logError.message;
  return { authorized: true, submissions, files, logs: (logRows ?? []) as ModerationLog[], error };
}

function fieldStorageName(fileName: string) {
  return fileName.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/_+/g, "_");
}

function tusEndpoint() {
  const override = import.meta.env.VITE_SUPABASE_STORAGE_TUS_URL as string | undefined;
  if (override?.trim()) return override.trim();
  const url = new URL(supabaseUrl);
  if (url.hostname.endsWith(".supabase.co")) {
    const ref = url.hostname.split(".")[0];
    return `https://${ref}.storage.supabase.co/storage/v1/upload/resumable`;
  }
  return `${url.origin}${url.pathname.replace(/\/$/, "")}/storage/v1/upload/resumable`;
}

function useSubmissionRecords() {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [files, setFiles] = useState<SubmittedFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const refresh = useCallback(async (showLoading = true) => {
    if (!supabase || !userId) { if (showLoading) setLoading(false); return; }
    if (showLoading) { setLoading(true); setError(""); }
    try {
      const result = await requestSubmissionRecords(userId);
      setSubmissions(result.submissions); setFiles(result.files); setError(result.error);
    } catch (requestError) {
      setError(errorMessage(requestError)); setSubmissions([]); setFiles([]);
    } finally { setLoading(false); }
  }, [userId]);
  useEffect(() => {
    if (!userId || !supabase) return;
    let active = true;
    void requestSubmissionRecords(userId).then((result) => {
      if (!active) return;
      setSubmissions(result.submissions); setFiles(result.files); setError(result.error); setLoading(false);
    }, (requestError: unknown) => {
      if (!active) return;
      setError(errorMessage(requestError)); setSubmissions([]); setFiles([]); setLoading(false);
    });
    return () => { active = false; };
  }, [userId]);
  return { submissions, files, loading, error, refresh, setError };
}

export function PublisherSubmissionPage() {
  const { user, session } = useAuth();
  const [searchParams] = useSearchParams();
  const draftId = searchParams.get("draft") ?? "";
  const [publisherName, setPublisherName] = useState(String(user?.user_metadata.publisher_name ?? ""));
  const [contactEmail, setContactEmail] = useState(user?.email ?? "");
  const [name, setName] = useState("");
  const [type, setType] = useState<ProductType>("software");
  const [category, setCategory] = useState(softwareCategories[0]);
  const [shortDescription, setShortDescription] = useState("");
  const [description, setDescription] = useState("");
  const [version, setVersion] = useState("");
  const [systems, setSystems] = useState<string[]>([]);
  const [license, setLicense] = useState("");
  const [licenseType, setLicenseType] = useState("unknown");
  const [pricingStatus, setPricingStatus] = useState<"free" | "paid" | "unlisted">("free");
  const [officialWebsite, setOfficialWebsite] = useState("");
  const [externalCheckoutUrl, setExternalCheckoutUrl] = useState("");
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [gumroadRightsConfirmed, setGumroadRightsConfirmed] = useState(false);
  const [privateScanConsentConfirmed, setPrivateScanConsentConfirmed] = useState(false);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [existingFiles, setExistingFiles] = useState<SubmittedFile[]>([]);
  const [pendingB2Uploads, setPendingB2Uploads] = useState<B2UploadSession[]>([]);
  const [uploadLimits, setUploadLimits] = useState<B2UploadStatus>({
    b2Configured: true, maxFileBytes: MAX_B2_FILE_BYTES, maxSubmissionBytes: MAX_B2_SUBMISSION_BYTES,
  });
  const [uploadLimitsLoading, setUploadLimitsLoading] = useState(true);
  const [scannerReady, setScannerReady] = useState(false);
  const [scannerStatusLoading, setScannerStatusLoading] = useState(true);
  const [draftLoadState, setDraftLoadState] = useState<{ id: string; complete: boolean }>({ id: "", complete: false });
  const loadingDraft = Boolean(draftId) && !(draftLoadState.id === draftId && draftLoadState.complete);
  const [submissionId, setSubmissionId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState("");
  const categories = type === "game" ? gameGenres : softwareCategories;
  const selectedQueueFiles = new Set(queue.map((item) => `${item.file.name.toLowerCase()}:${item.file.size}:${item.file.lastModified}`));
  const existingFileNames = new Set(existingFiles.map((item) => item.original_filename.toLowerCase()));
  const pendingB2Size = pendingB2Uploads.reduce((sum, item) =>
    selectedQueueFiles.has(`${item.original_filename.toLowerCase()}:${item.expected_size}:${item.last_modified_ms}`)
      || existingFileNames.has(item.original_filename.toLowerCase()) ? sum : sum + Number(item.expected_size), 0);
  const totalSize = existingFiles.reduce((sum, item) => sum + item.byte_size, 0)
    + queue.reduce((sum, item) => sum + item.file.size, 0) + pendingB2Size;
  useDocumentTitle("Publish your software");

  useEffect(() => {
    let active = true;
    void getB2UploadStatus().then((status) => {
      if (active) setUploadLimits(status);
    }, () => {
      if (active) setUploadLimits({ b2Configured: false, maxFileBytes: MAX_LEGACY_FILE_SIZE, maxSubmissionBytes: LEGACY_SUBMISSION_SIZE });
    }).finally(() => { if (active) setUploadLimitsLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    if (!supabase) { setScannerReady(false); setScannerStatusLoading(false); return () => { active = false; }; }
    void supabase.functions.invoke("scan-service-status", { body: {} }).then(({ data, error: scanError }) => {
      if (active) setScannerReady(!scanError && data?.ready === true);
    }).catch(() => { if (active) setScannerReady(false); }).finally(() => { if (active) setScannerStatusLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    if (!draftId || !supabase || !user) return () => { active = false; };
    void (async () => {
      const { data, error: draftError } = await supabase.from("product_submissions").select("*")
        .eq("id", draftId).eq("owner_id", user.id).maybeSingle();
      if (!active) return;
      if (draftError || !data || !["draft", "uploading", "rejected"].includes(data.status)) {
        setError(draftError?.message ?? "We couldn’t open this submission for editing."); setDraftLoadState({ id: draftId, complete: true }); return;
      }
      setError("");
      setSubmissionId(data.id); setPublisherName(data.publisher_name); setContactEmail(data.contact_email);
      setName(data.product_name); setType(data.product_type); setCategory(data.category);
      setShortDescription(data.short_description); setDescription(data.description); setVersion(data.version);
      setSystems(data.operating_systems ?? []); setLicense(data.license); setLicenseType(data.license_type);
      setPricingStatus(data.pricing_status === "paid" || data.pricing_status === "unlisted" ? data.pricing_status : "free");
      setOfficialWebsite(data.official_website ?? "");
      setExternalCheckoutUrl(data.external_checkout_url ?? "");
      const { data: files, error: fileError } = await supabase.from("submission_files")
        .select("id,submission_id,original_filename,storage_path,storage_provider,storage_etag,byte_size,content_type,sha256,supported_systems,safety_status,malware_scan_status,scan_engine_count,scan_detected_count,scan_engine_version,scan_started_at,scan_completed_at,created_at,file_kind")
        .eq("submission_id", draftId);
      if (!active) return;
      if (fileError) setError(fileError.message);
      setExistingFiles((files ?? []) as SubmittedFile[]);
      try {
        const pending = await listB2Uploads(draftId);
        if (active) setPendingB2Uploads(pending.uploads);
      } catch {
        // B2's resumable upload function is optional until the owner's bucket is configured.
      }
      setDraftLoadState({ id: draftId, complete: true });
    })();
    return () => { active = false; };
  }, [draftId, user]);

  function handleTypeChange(nextType: ProductType) {
    setType(nextType);
    setCategory(nextType === "game" ? gameGenres[0] : softwareCategories[0]);
  }

  function addFiles(event: ChangeEvent<HTMLInputElement>, kind: FileKind) {
    setError("");
    const nextFiles = Array.from(event.currentTarget.files ?? []);
    const existingKindCount = queue.filter((item) => item.kind === kind).length + existingFiles.filter((item) => item.file_kind === kind).length;
    if ((kind === "banner" || kind === "icon") && existingKindCount > 0) {
      setError(`Remove the current ${fileKindLabel(kind).toLowerCase()} before choosing a replacement.`);
      event.currentTarget.value = "";
      return;
    }
    if ((kind === "banner" || kind === "icon") && nextFiles.length > 1) {
      setError(`Choose one ${fileKindLabel(kind).toLowerCase()} image.`);
      event.currentTarget.value = "";
      return;
    }
    const existingNames = new Set([...queue.map((item) => item.file.name.toLowerCase()), ...existingFiles.map((item) => item.original_filename.toLowerCase())]);
    const accepted: QueueItem[] = [];
    for (const file of nextFiles) {
      const extension = file.name.split(".").at(-1)?.toLowerCase() ?? "";
      const supportedExtensions = kind === "distribution" ? ACCEPTED_EXTENSIONS : IMAGE_EXTENSIONS;
      const maxSize = kind === "distribution" ? uploadLimits.maxFileBytes : kind === "icon" ? MAX_ICON_SIZE : MAX_BANNER_SIZE;
      if (!supportedExtensions.includes(extension)) { setError(`${file.name}: unsupported ${kind === "distribution" ? "distribution file" : "image"} extension.`); continue; }
      if (file.size <= 0 || file.size > maxSize) {
        const limit = kind === "distribution" ? readableSize(uploadLimits.maxFileBytes) : kind === "icon" ? "2 MiB" : "8 MiB";
        setError(`${file.name}: files must be between 1 byte and ${limit}.`); continue;
      }
      const interrupted = kind === "distribution"
        ? pendingB2Uploads.find((upload) => upload.original_filename.toLowerCase() === file.name.toLowerCase())
        : undefined;
      if (interrupted && (Number(interrupted.expected_size) !== file.size || Number(interrupted.last_modified_ms) !== file.lastModified)) {
        setError(`${file.name}: an interrupted upload with this name exists. Choose the exact same file to resume it, or discard the interrupted upload below.`); continue;
      }
      if (existingNames.has(file.name.toLowerCase())) { setError(`${file.name}: each filename must be unique in this submission.`); continue; }
      if (kind === "screenshot" && existingFiles.filter((item) => item.file_kind === "screenshot").length + queue.filter((item) => item.kind === "screenshot").length + accepted.length >= MAX_SCREENSHOTS) {
        setError(`A listing can include up to ${MAX_SCREENSHOTS} screenshots.`); continue;
      }
      existingNames.add(file.name.toLowerCase());
      accepted.push({
        id: crypto.randomUUID(), file, kind,
        supportedSystems: kind === "distribution" ? [...(interrupted?.supported_systems?.length ? interrupted.supported_systems : systems)] : [],
        state: "queued", progress: 0,
      });
    }
    const nextQueue = [...queue, ...accepted];
    const nextSelectedFiles = new Set(nextQueue.map((item) => `${item.file.name.toLowerCase()}:${item.file.size}:${item.file.lastModified}`));
    const remainingInterruptedBytes = pendingB2Uploads.reduce((sum, upload) =>
      nextSelectedFiles.has(`${upload.original_filename.toLowerCase()}:${upload.expected_size}:${upload.last_modified_ms}`) ? sum : sum + Number(upload.expected_size), 0);
    if (existingFiles.reduce((sum, item) => sum + item.byte_size, 0) + nextQueue.reduce((sum, item) => sum + item.file.size, 0) + remainingInterruptedBytes > uploadLimits.maxSubmissionBytes) {
      setError(`A submission can include up to ${readableSize(uploadLimits.maxSubmissionBytes)} across all files.`);
      event.currentTarget.value = "";
      return;
    }
    setQueue((current) => [...current, ...accepted]);
    event.currentTarget.value = "";
  }

  async function startTusUpload(file: File, path: string, itemId: string, activeSubmissionId: string, kind: FileKind, supportedSystems: string[]) {
    if (!session || !supabase) throw new Error("Your session expired. Sign in again before uploading.");
    const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;
    await new Promise<void>((resolve, reject) => {
      const upload = new tus.Upload(file, {
        endpoint: tusEndpoint(),
        retryDelays: [0, 1000, 3000, 5000],
        headers: { authorization: `Bearer ${session.access_token}`, apikey: publishableKey },
        metadata: { bucketName: "submission-quarantine", objectName: path, contentType: "application/octet-stream", cacheControl: "3600" },
        uploadSize: file.size,
        chunkSize: 6 * 1024 * 1024,
        onError(uploadError) { reject(uploadError); },
        onProgress(bytesUploaded, bytesTotal) {
          const percent = Math.round(bytesUploaded / bytesTotal * 100);
          setQueue((current) => current.map((item) => item.id === itemId ? { ...item, progress: percent } : item));
          setProgress(`Uploading ${file.name} · ${percent}%`);
        },
        onSuccess() { resolve(); },
      });
      upload.start();
    });
    const { error: registerError } = await supabase.functions.invoke("register-submission-file", {
      body: { submissionId: activeSubmissionId, storagePath: path, originalFilename: file.name, fileKind: kind, supportedSystems },
    });
    if (registerError) throw registerError;
  }

  async function startB2Upload(file: File, itemId: string, activeSubmissionId: string, itemSupportedSystems: string[]) {
    const result = await resumeOrStartB2Upload({
      file,
      submissionId: activeSubmissionId,
      supportedSystems: itemSupportedSystems,
      onSession(sessionInfo) {
        setQueue((current) => current.map((item) => item.id === itemId
          ? { ...item, sessionId: sessionInfo.id, provider: "b2", supportedSystems: sessionInfo.supportedSystems }
          : item));
      },
      onProgress(percent) {
        setQueue((current) => current.map((item) => item.id === itemId ? { ...item, progress: percent } : item));
        setProgress(`Uploading ${file.name} · ${percent}%`);
      },
    });
    setPendingB2Uploads((current) => current.filter((upload) => upload.original_filename.toLowerCase() !== file.name.toLowerCase()));
    return result;
  }

  function toggleQueuedPlatform(itemId: string, system: string, checked: boolean) {
    setQueue((current) => current.map((item) => {
      if (item.id !== itemId) return item;
      const next = checked
        ? [...new Set([...item.supportedSystems, system])]
        : item.supportedSystems.filter((entry) => entry !== system);
      return { ...item, supportedSystems: next };
    }));
  }

  async function saveExistingFilePlatforms(file: SubmittedFile, nextSystems: string[]) {
    if (!supabase || nextSystems.length === 0) return;
    setBusy(true); setError("");
    try {
      const { error: updateError } = await supabase.functions.invoke("b2-submission-upload", {
        body: { action: "set-platforms", fileId: file.id, supportedSystems: nextSystems },
      });
      if (updateError) throw new Error(await functionErrorMessage(updateError));
      setExistingFiles((current) => current.map((entry) => entry.id === file.id
        ? { ...entry, supported_systems: nextSystems }
        : entry));
    } catch (updateError) { setError(errorMessage(updateError)); }
    finally { setBusy(false); }
  }

  function toggleExistingPlatform(file: SubmittedFile, system: string, checked: boolean) {
    const current = file.supported_systems?.length ? file.supported_systems : [...systems];
    const next = checked ? [...new Set([...current, system])] : current.filter((entry) => entry !== system);
    if (!next.length) { setError("Each distribution file must support at least one operating system."); return; }
    void saveExistingFilePlatforms(file, next);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setProgress("");
    try {
      if (!supabase || !user) throw new Error("Supabase authentication is required to submit software.");
      if (!scannerReady) throw new Error("Private malware screening is unavailable. Your files have not been uploaded.");
      const checkoutUrl = pricingStatus === "paid" ? normalizeGumroadProductUrl(externalCheckoutUrl) : null;
      if (pricingStatus === "paid" && !checkoutUrl) throw new Error("Add a valid Gumroad product link before choosing a paid listing.");
      if (pricingStatus === "paid" && !gumroadRightsConfirmed) throw new Error("Confirm that you control the Gumroad page and have rights to sell this product there.");
      if (!rightsConfirmed) throw new Error("Confirm that you have rights to distribute these files before submitting.");
      if (!privateScanConsentConfirmed) throw new Error("Confirm that distribution files will receive private malware screening before publication.");
      const priceAmountMinor = null;
      if (![...existingFiles.map((item) => item.file_kind), ...queue.map((item) => item.kind)].includes("distribution")) throw new Error("Add at least one installer or archive. Product images are optional.");
      if (!systems.length) throw new Error("Choose at least one operating system.");
      const queuePlatformError = queue.find((item) => item.kind === "distribution"
        && (!item.supportedSystems.length || item.supportedSystems.some((system) => !systems.includes(system))));
      if (queuePlatformError) throw new Error(`Choose valid supported platforms for ${queuePlatformError.file.name}.`);
      const existingPlatformError = existingFiles.find((item) => item.file_kind === "distribution"
        && item.supported_systems?.some((system) => !systems.includes(system)));
      if (existingPlatformError) throw new Error(`Update the platform tags for ${existingPlatformError.original_filename} to match the product's supported operating systems.`);
      let idForUpload = submissionId;
      if (!idForUpload) {
        const profileResult = await supabase.from("publisher_profiles").upsert({
          user_id: user.id, publisher_name: publisherName.trim(), contact_email: contactEmail.trim(),
        }, { onConflict: "user_id" });
        if (profileResult.error) throw profileResult.error;
        const { data, error: createError } = await supabase.from("product_submissions").insert({
          owner_id: user.id, publisher_name: publisherName.trim(), contact_email: contactEmail.trim(),
          product_name: name.trim(), product_type: type, category, short_description: shortDescription.trim(),
          description: description.trim(), version: version.trim(), operating_systems: systems,
          license: license.trim(), license_type: licenseType,
          pricing_status: pricingStatus, price_amount_minor: priceAmountMinor, pricing_currency: "INR",
          external_checkout_url: checkoutUrl, official_website: officialWebsite.trim() || null, status: "draft", rights_confirmed: false,
        }).select("id").single();
        if (createError) throw createError;
        idForUpload = data.id;
        setSubmissionId(idForUpload);
      }
      const { error: beginError } = await supabase.functions.invoke("begin-submission-upload", {
        body: { submissionId: idForUpload, rightsConfirmed, privateScanConsentConfirmed },
      });
      if (beginError) throw new Error(await functionErrorMessage(beginError));
      for (const item of queue) {
        if (item.state === "complete") continue;
        setQueue((current) => current.map((entry) => entry.id === item.id ? { ...entry, state: "uploading", progress: 0, error: undefined } : entry));
        try {
          if (item.kind === "distribution") {
            try {
              const uploaded = await startB2Upload(item.file, item.id, idForUpload, item.supportedSystems);
              setQueue((current) => current.map((entry) => entry.id === item.id
                ? { ...entry, state: "complete", progress: 100, sessionId: undefined, fileId: uploaded.fileId, provider: "b2" }
                : entry));
            } catch (uploadError) {
              const b2Unavailable = uploadError instanceof B2UploadError
                && (uploadError.code === "B2_NOT_CONFIGURED" || uploadError.code === "B2_FUNCTION_UNAVAILABLE");
              const canUseLegacy = uploadError instanceof B2UploadError
                && (uploadError.code === "B2_NOT_CONFIGURED" || uploadError.code === "B2_FUNCTION_UNAVAILABLE")
                && item.file.size <= MAX_LEGACY_FILE_SIZE
                && totalSize <= LEGACY_SUBMISSION_SIZE;
              if (!canUseLegacy) {
                if (b2Unavailable && (item.file.size > MAX_LEGACY_FILE_SIZE || totalSize > LEGACY_SUBMISSION_SIZE)) {
                  throw new Error("Backblaze B2 is not configured yet. Until it is, the existing Supabase fallback is limited to 50 MiB per file and 200 MiB per submission.");
                }
                throw uploadError;
              }
              const path = `${user.id}/${idForUpload}/${crypto.randomUUID()}_${fieldStorageName(item.file.name)}`;
              setProgress("Backblaze B2 is not configured yet. Using the existing Supabase upload for this file, which is limited to 50 MiB.");
              setQueue((current) => current.map((entry) => entry.id === item.id
                ? { ...entry, provider: "supabase", path, progress: 0 }
                : entry));
              await startTusUpload(item.file, path, item.id, idForUpload, item.kind, item.supportedSystems);
              setQueue((current) => current.map((entry) => entry.id === item.id
                ? { ...entry, state: "complete", progress: 100, path, provider: "supabase" }
                : entry));
            }
          } else {
            const path = `${user.id}/${idForUpload}/${crypto.randomUUID()}_${fieldStorageName(item.file.name)}`;
            setQueue((current) => current.map((entry) => entry.id === item.id ? { ...entry, path, provider: "supabase" } : entry));
            await startTusUpload(item.file, path, item.id, idForUpload, item.kind, item.supportedSystems);
            setQueue((current) => current.map((entry) => entry.id === item.id
              ? { ...entry, state: "complete", progress: 100, path, provider: "supabase" }
              : entry));
          }
        } catch (uploadError) {
          setQueue((current) => current.map((entry) => entry.id === item.id ? { ...entry, state: "error", error: errorMessage(uploadError) } : entry));
          throw new Error(`${item.file.name}: ${errorMessage(uploadError)}`);
        }
      }
      const { data: submitResult, error: submitError } = await supabase.functions.invoke("submit-submission", {
        body: {
          submissionId: idForUpload, rightsConfirmed, gumroadRightsConfirmed, privateScanConsentConfirmed,
          metadata: { publisherName, contactEmail, name, type, category, shortDescription, description, version, operatingSystems: systems, license, licenseType, officialWebsite, externalCheckoutUrl: checkoutUrl, pricingStatus, priceAmountMinor },
        },
      });
      if (submitError) throw new Error(await functionErrorMessage(submitError));
      if (submitResult?.status === "pending_review" && Array.isArray(submitResult.fileIds)) {
        setProgress("Your files are queued for private ClamAV screening. A free GitHub Actions runner checks the queue about every five minutes; large files take longer. They stay unavailable until screening finishes.");
        for (const fileId of submitResult.fileIds as string[]) {
          await scanPrivateFile(fileId);
        }
        const { data: finalSubmission, error: finalReadError } = await supabase.from("product_submissions")
          .select("status,rejection_reason").eq("id", idForUpload).eq("owner_id", user.id).maybeSingle();
        if (finalReadError) throw finalReadError;
        if (finalSubmission?.status === "rejected") throw new Error(finalSubmission.rejection_reason ?? "A submitted file was flagged and the listing remains private.");
        if (finalSubmission?.status !== "approved") {
          setProgress("Your submission is waiting for private screening. The runner may take five minutes or longer to start, and large files take longer. Your files remain private; check the publisher dashboard for updates.");
          window.location.assign(getAppPath("publisher?submitted=1"));
          return;
        }
      }
      setProgress("Private file screening and product checks are complete. Your listing is live; installer files remain private until an authorized download.");
      window.location.assign(getAppPath("publisher?submitted=1"));
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(false); }
  }

  async function removeQueued(id: string) {
    const item = queue.find((entry) => entry.id === id);
    if (item && supabase && (item.fileId || item.sessionId || item.path)) {
      setBusy(true); setError("");
      try {
        if (item.fileId && item.provider === "b2") await deleteB2File(item.fileId);
        else if (item.sessionId && item.provider === "b2") await abortB2Upload(item.sessionId);
        else if (item.path) {
          const { error: storageError } = await supabase.storage.from("submission-quarantine").remove([item.path]);
          if (storageError) throw storageError;
          const { error: metadataError } = await supabase.from("submission_files").delete().eq("storage_path", item.path);
          if (metadataError) throw metadataError;
        }
      } catch (removeError) { setError(errorMessage(removeError)); setBusy(false); return; }
    }
    setQueue((current) => current.filter((entry) => entry.id !== id)); setBusy(false);
  }

  async function removeExistingFile(file: SubmittedFile) {
    if (!supabase) return;
    setBusy(true); setError("");
    try {
      if (file.storage_provider === "b2") await deleteB2File(file.id);
      else {
        const { error: storageError } = await supabase.storage.from("submission-quarantine").remove([file.storage_path]);
        if (storageError) throw storageError;
        const { error: metadataError } = await supabase.from("submission_files").delete().eq("id", file.id);
        if (metadataError) throw metadataError;
      }
      setExistingFiles((current) => current.filter((entry) => entry.id !== file.id));
    } catch (removeError) { setError(errorMessage(removeError)); }
    setBusy(false);
  }

  async function discardPendingB2Upload(upload: B2UploadSession) {
    setBusy(true); setError("");
    try {
      await abortB2Upload(upload.id);
      setPendingB2Uploads((current) => current.filter((entry) => entry.id !== upload.id));
    } catch (abortError) { setError(errorMessage(abortError)); }
    setBusy(false);
  }

  return (
    <main className="publisher-page page-frame">
      <div className="publisher-page__intro"><Link to="/publisher" className="back-link">Publisher dashboard <ArrowRight size={15} /></Link><span className="eyebrow eyebrow--rule">For creators and publishers</span><h1>Share your game or app.</h1><p>Tell us about your product and add the files people will need. We check the files and details before an eligible listing goes live.</p></div>
      <div className="publisher-submit-layout">
        <form className="publisher-form" onSubmit={(event) => void handleSubmit(event)}>
          <section className="form-section"><span className="form-section__index">01 / You</span><h2>A few details about you</h2><div className="form-grid"><label>Publisher or studio<input required maxLength={120} value={publisherName} onChange={(event) => setPublisherName(event.target.value)} autoComplete="organization" /></label><label>Contact email<input required type="email" maxLength={254} value={contactEmail} onChange={(event) => setContactEmail(event.target.value)} autoComplete="email" /></label></div></section>
          <section className="form-section"><span className="form-section__index">02 / Your product</span><h2>Tell us what you’ve made</h2><div className="form-grid"><label>Is it a game or software?<select value={type} onChange={(event) => handleTypeChange(event.target.value as ProductType)}><option value="software">Software</option><option value="game">Game</option></select></label><label>Category<select required value={category} onChange={(event) => setCategory(event.target.value)}>{categories.map((option) => <option key={option} value={option}>{option}</option>)}</select></label><label className="form-grid__full">Product name<input required maxLength={160} value={name} onChange={(event) => setName(event.target.value)} /></label><label className="form-grid__full">A short introduction <small>{shortDescription.length}/240</small><textarea required minLength={20} maxLength={240} rows={3} value={shortDescription} onChange={(event) => setShortDescription(event.target.value)} /></label><label className="form-grid__full">More about your product<textarea required minLength={40} maxLength={8000} rows={6} value={description} onChange={(event) => setDescription(event.target.value)} /></label><label>Version<input required maxLength={80} placeholder="For example: 1.0.0" value={version} onChange={(event) => setVersion(event.target.value)} /></label><label>License type<select value={licenseType} onChange={(event) => setLicenseType(event.target.value)}>{LICENSE_OPTIONS.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label><label>License name<input required maxLength={160} placeholder="For example: MIT License" value={license} onChange={(event) => setLicense(event.target.value)} /></label><label>Product website <small>Optional</small><input type="url" placeholder="https://" value={officialWebsite} onChange={(event) => setOfficialWebsite(event.target.value)} /></label></div><fieldset className="os-fieldset"><legend>Which systems does it run on?</legend>{OPERATING_SYSTEMS.map((system) => <label key={system}><input type="checkbox" checked={systems.includes(system)} onChange={(event) => setSystems((current) => event.target.checked ? [...current, system] : current.filter((item) => item !== system))} />{system}</label>)}</fieldset></section>
          <section className="form-section">
            <span className="form-section__index">03 / Pricing</span>
            <h2>How should people get it?</h2>
            <div className="form-grid">
              <label>Product availability<select value={pricingStatus} onChange={(event) => setPricingStatus(event.target.value as "free" | "paid" | "unlisted")}><option value="free">Free · Softish delivery</option><option value="paid">Paid · Gumroad checkout</option><option value="unlisted">Listing only · no checkout</option></select></label>
              {pricingStatus === "paid" && <>
                <label className="form-grid__full">Gumroad product page<input required type="url" inputMode="url" autoComplete="url" placeholder="https://yourname.gumroad.com/l/product" value={externalCheckoutUrl} onChange={(event) => setExternalCheckoutUrl(event.target.value)} aria-describedby="gumroad-checkout-help" /></label>
                <p className="form-grid__full form-section__help" id="gumroad-checkout-help">Create the product on your own Gumroad account and upload the customer download there. Buyers will leave Softish to pay and download from Gumroad. Softish can’t verify the sale or unlock this upload. Gumroad sets the checkout price, payment options, fees, eligibility and payouts. <Link to="/publisher/payments">See the Gumroad setup guide</Link>.</p>
              </>}
            </div>
          </section>
          <section className="form-section">
            <span className="form-section__index">04 / Files and artwork</span>
            <h2>Add the files and artwork</h2>
            <p className="form-section__help">Add a separate installer or archive for each system you support, then tag each file so people can pick the right one. A banner, product icon and up to eight screenshots are optional, but they help people get a feel for your product.</p>
            <label className="file-picker">
              <input type="file" multiple accept=".exe,.msi,.zip,.7z,.rar,.msix" disabled={busy || loadingDraft || uploadLimitsLoading || scannerStatusLoading || !scannerReady} onChange={(event) => addFiles(event, "distribution")} />
              <UploadCloud size={23} /><strong>{submissionId ? "Add files to this draft" : "Choose one or more files"}</strong>
              <span>{scannerStatusLoading ? "Checking the private scan queue…" : !scannerReady ? "Private screening is not configured; uploads remain disabled." : uploadLimitsLoading ? "Checking secure storage limits…" : uploadLimits.b2Configured
                ? `.exe, .msi, .zip, .7z, .rar or .msix · up to ${readableSize(uploadLimits.maxFileBytes)} each · multipart upload resumes after interruption`
                : `Supabase fallback · up to ${readableSize(uploadLimits.maxFileBytes)} per file · ${readableSize(uploadLimits.maxSubmissionBytes)} per submission`}</span>
            </label>
            <div className="publisher-media-options">
              <div className="banner-upload-option">
                <div className="banner-upload-option__copy"><ImageIcon size={19} /><div><strong>Banner <small>Optional</small></strong><span>PNG, JPEG or WebP · up to 8 MiB · wide artwork for your listing</span></div></div>
                <label className="button button--outline button--small banner-upload-option__button">
                  <input type="file" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" disabled={busy || loadingDraft || uploadLimitsLoading || scannerStatusLoading || !scannerReady} onChange={(event) => addFiles(event, "banner")} />
                  {existingFiles.some((file) => file.file_kind === "banner") || queue.some((item) => item.kind === "banner") ? "Banner selected" : "Choose banner"}
                </label>
              </div>
              <div className="banner-upload-option">
                <div className="banner-upload-option__copy"><ImageIcon size={19} /><div><strong>Product icon <small>Optional</small></strong><span>PNG, JPEG or WebP · up to 2 MiB · a square image beside your product name</span></div></div>
                <label className="button button--outline button--small banner-upload-option__button">
                  <input type="file" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" disabled={busy || loadingDraft || uploadLimitsLoading || scannerStatusLoading || !scannerReady} onChange={(event) => addFiles(event, "icon")} />
                  {existingFiles.some((file) => file.file_kind === "icon") || queue.some((item) => item.kind === "icon") ? "Icon selected" : "Choose icon"}
                </label>
              </div>
              <div className="banner-upload-option">
                <div className="banner-upload-option__copy"><ImageIcon size={19} /><div><strong>Screenshots <small>Optional · up to 8</small></strong><span>PNG, JPEG or WebP · up to 8 MiB each · shown on your product page</span></div></div>
                <label className="button button--outline button--small banner-upload-option__button">
                  <input type="file" multiple accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" disabled={busy || loadingDraft || uploadLimitsLoading || scannerStatusLoading || !scannerReady} onChange={(event) => addFiles(event, "screenshot")} />
                  {existingFiles.filter((file) => file.file_kind === "screenshot").length + queue.filter((item) => item.kind === "screenshot").length > 0
                    ? `${existingFiles.filter((file) => file.file_kind === "screenshot").length + queue.filter((item) => item.kind === "screenshot").length} selected`
                    : "Choose screenshots"}
                </label>
              </div>
            </div>
            {(existingFiles.length > 0 || queue.length > 0 || pendingB2Uploads.length > 0) && <div className="upload-list" aria-live="polite">
              {existingFiles.map((file) => <div className="upload-file" key={file.id}>
                <span className="upload-file__icon">{file.file_kind === "distribution" ? <FileCheck2 size={17} /> : <ImageIcon size={17} />}</span>
                <div className="upload-file__main"><strong>{file.original_filename}</strong><small>{fileKindLabel(file.file_kind)} · {readableSize(file.byte_size)} · {fileValidationLabel(file)}</small>{file.file_kind === "distribution" && <fieldset className="upload-platforms" disabled={busy || loadingDraft}><legend>Download for</legend>{systems.map((system) => <label key={system}><input type="checkbox" checked={(file.supported_systems?.length ? file.supported_systems : systems).includes(system)} onChange={(event) => toggleExistingPlatform(file, system, event.target.checked)} />{system}</label>)}</fieldset>}</div>
                <button type="button" className="remove-file" aria-label={"Remove " + file.original_filename} disabled={busy} onClick={() => void removeExistingFile(file)}><Trash2 size={16} /></button>
                <span className="upload-file__size">{readableSize(file.byte_size)}</span>
              </div>)}
              {queue.map((item) => <div className="upload-file" key={item.id}>
                <span className="upload-file__icon">{item.kind !== "distribution" ? <ImageIcon size={17} /> : item.state === "complete" ? <FileCheck2 size={17} /> : item.state === "error" ? <FileWarning size={17} /> : <FileArchive size={17} />}</span>
                <div className="upload-file__main"><strong>{item.file.name}</strong><small>{fileKindLabel(item.kind)} · {readableSize(item.file.size)}{item.state === "complete" ? " · uploaded; format and metadata checks passed" : item.state === "error" ? " · " + item.error : item.state === "uploading" ? " · " + item.progress + "% uploaded" : " · ready"}</small>{item.state === "uploading" && <span className="upload-progress"><i style={{ width: String(item.progress) + "%" }} /></span>}{item.kind === "distribution" && <fieldset className="upload-platforms" disabled={busy || loadingDraft}><legend>This package runs on</legend>{systems.map((system) => <label key={system}><input type="checkbox" checked={item.supportedSystems.includes(system)} onChange={(event) => toggleQueuedPlatform(item.id, system, event.target.checked)} />{system}</label>)}</fieldset>}</div>
                <button type="button" className="remove-file" aria-label={"Remove " + item.file.name} disabled={busy} onClick={() => void removeQueued(item.id)}><Trash2 size={16} /></button>
                <span className="upload-file__size">{readableSize(item.file.size)}</span>
              </div>)}
      {pendingB2Uploads.map((upload) => <div className="upload-file" key={upload.id}>
                <span className="upload-file__icon"><FileWarning size={17} /></span>
                <div className="upload-file__main"><strong>{upload.original_filename}</strong><small>{upload.completed_at ? "Upload finished; ready to continue" : "Upload paused"} · {readableSize(Number(upload.expected_size))} · choose the same file again to resume</small>{upload.supported_systems?.length ? <small>For: {upload.supported_systems.join(", ")}</small> : null}</div>
                <button type="button" className="remove-file" aria-label={`Discard interrupted upload ${upload.original_filename}`} disabled={busy} onClick={() => void discardPendingB2Upload(upload)}><Trash2 size={16} /></button>
                <span className="upload-file__size">{readableSize(Number(upload.expected_size))}</span>
              </div>)}
              <div className="upload-total"><span>Total upload size</span><strong>{readableSize(totalSize)} / {readableSize(uploadLimits.maxSubmissionBytes)}</strong></div>
            </div>}
          </section>          <section className="form-section form-section--declaration"><span className="form-section__index">05 / Rights and file screening</span><h2>Distribution declaration</h2><label className="rights-check"><input type="checkbox" checked={rightsConfirmed} onChange={(event) => setRightsConfirmed(event.target.checked)} required /><span>{RIGHTS_TEXT}</span></label>{pricingStatus === "paid" && <label className="rights-check"><input type="checkbox" checked={gumroadRightsConfirmed} onChange={(event) => setGumroadRightsConfirmed(event.target.checked)} required /><span>{GUMROAD_RIGHTS_TEXT}</span></label>}<label className="rights-check"><input type="checkbox" checked={privateScanConsentConfirmed} onChange={(event) => setPrivateScanConsentConfirmed(event.target.checked)} required /><span>I understand that Softish will send my private distribution files through a temporary GitHub Actions runner for ClamAV screening. The queue is checked about every five minutes, and a clean result is not a guarantee that a file is safe.</span></label><p className="rights-text">Malware and unauthorized copyrighted software are prohibited. New distribution files stay private unless the screening process completes and the listing checks pass. Softish does not certify files as harmless.</p></section>
          {error && <p className="form-alert form-alert--error" role="alert">{error}</p>}{progress && <p className="form-alert form-alert--success" role="status">{progress}</p>}
           <div className="publisher-form__actions"><button className="button button--primary" disabled={busy || loadingDraft || uploadLimitsLoading || scannerStatusLoading || !scannerReady}>{busy ? <><LoaderCircle className="spin" size={16} /> Uploading and queueing screening…</> : submissionId ? "Resume upload and submit" : "Upload and submit"}<ArrowRight size={16} /></button><Link className="text-link" to="/publisher">Leave without saving <ArrowUpRight size={15} /></Link></div>
        </form>
        <aside className="publisher-guidance"><div className="guidance-block"><LockKeyhole size={18} /><span className="eyebrow">Your files</span><h3>Kept private while we review.</h3><p>Submitted distribution files stay private during screening. Downloads become available only through an approved listing’s authorized delivery method.</p></div><div className="guidance-block"><ShieldCheck size={18} /><span className="eyebrow">Rights and safety</span><h3>Share only what you can distribute.</h3><p>You must own or have permission to share every file and image. Malware and unauthorized copyrighted software are prohibited. Screening can miss threats and does not certify that a file is safe.</p></div><p className="form-section__help">Need help with a submission? <a href="mailto:support@softish.store">support@softish.store</a> · Publisher enquiries: <a href="mailto:partnerships@softish.store">partnerships@softish.store</a></p><Link className="text-link" to="/terms">Publisher terms and rights <ArrowUpRight size={14} /></Link></aside>
      </div>
    </main>
  );
}

function SubmissionEditor({ submission, onSaved }: { submission: Submission; onSaved: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pricingStatus, setPricingStatus] = useState(submission.pricing_status);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!supabase) return;
    const form = new FormData(event.currentTarget);
    const pricingStatus = String(form.get("pricing_status"));
    const externalCheckoutUrl = pricingStatus === "paid" ? normalizeGumroadProductUrl(String(form.get("external_checkout_url") ?? "")) : null;
    if (pricingStatus === "paid" && !externalCheckoutUrl) { setError("Add a valid HTTPS Gumroad product page for paid listings."); return; }
    if (!["unlisted", "free", "paid"].includes(pricingStatus)) { setError("Choose a valid product availability option."); return; }
    const priceAmountMinor = null;
    setBusy(true); setError("");
    const { error: updateError } = await supabase.from("product_submissions").update({
      publisher_name: String(form.get("publisher_name")).trim(), contact_email: String(form.get("contact_email")).trim(),
      product_name: String(form.get("product_name")).trim(), category: String(form.get("category")).trim(),
      short_description: String(form.get("short_description")).trim(), description: String(form.get("description")).trim(),
      version: String(form.get("version")).trim(), license: String(form.get("license")).trim(),
      official_website: String(form.get("official_website")).trim() || null,
      pricing_status: pricingStatus, price_amount_minor: priceAmountMinor, pricing_currency: "INR",
      external_checkout_url: externalCheckoutUrl,
    }).eq("id", submission.id);
    if (updateError) setError(updateError.message); else onSaved();
    setBusy(false);
  }
  return <details className="submission-edit"><summary>Continue editing this draft <ChevronDown size={15} /></summary><form className="publisher-form publisher-form--compact" onSubmit={(event) => void save(event)}><div className="form-grid"><label>Publisher or studio<input name="publisher_name" required defaultValue={submission.publisher_name} /></label><label>Contact email<input name="contact_email" required type="email" defaultValue={submission.contact_email} /></label><label>Product name<input name="product_name" required defaultValue={submission.product_name} /></label><label>Category<input name="category" required defaultValue={submission.category} /></label><label className="form-grid__full">A short introduction<textarea name="short_description" required minLength={20} maxLength={240} defaultValue={submission.short_description} /></label><label className="form-grid__full">More about your product<textarea name="description" required minLength={40} maxLength={8000} rows={4} defaultValue={submission.description} /></label><label>Version<input name="version" required defaultValue={submission.version} /></label><label>License<input name="license" required defaultValue={submission.license} /></label><label>Availability<select name="pricing_status" value={pricingStatus} onChange={(event) => setPricingStatus(event.target.value as Submission["pricing_status"])}><option value="free">Free</option><option value="paid">Paid · Gumroad link</option><option value="unlisted">Listing only</option></select></label><label className="form-grid__full">Gumroad product page <small>{pricingStatus === "paid" ? "Required for paid listings" : "Optional"}</small><input name="external_checkout_url" type="url" defaultValue={submission.external_checkout_url ?? ""} placeholder="https://yourname.gumroad.com/l/product" /></label><label className="form-grid__full">Product website<input name="official_website" type="url" defaultValue={submission.official_website ?? ""} /></label></div>{error && <p className="form-alert form-alert--error">{error}</p>}<button className="button button--primary" disabled={busy}>{busy ? "Saving…" : "Save draft"}</button></form></details>;
}

export function PublisherDashboardPage() {
  const { submissions, files, loading, error, refresh, setError } = useSubmissionRecords();
  const [busyId, setBusyId] = useState("");
  const [publisherProducts, setPublisherProducts] = useState<Record<string, { id: string; status: "active" | "suspended" | "removed"; pricing_status: Submission["pricing_status"] }>>({});
  useDocumentTitle("Publisher dashboard");
  useEffect(() => {
    const approvedIds = submissions.filter((item) => item.status === "approved").map((item) => item.id);
    if (!supabase || approvedIds.length === 0) return;
    let active = true;
    void supabase.from("products").select("id,submission_id,status,pricing_status").in("submission_id", approvedIds)
      .then(({ data }) => {
        if (!active) return;
        setPublisherProducts(Object.fromEntries((data ?? []).map((item) => [item.submission_id, item])));
      });
    return () => { active = false; };
  }, [submissions]);
  async function withdraw(id: string) {
    if (!supabase) return;
    setBusyId(id); setError("");
    const { error: invokeError } = await supabase.functions.invoke("withdraw-submission", { body: { submissionId: id } });
    if (invokeError) setError(invokeError.message); else await refresh();
    setBusyId("");
  }
  async function resumePrivateScan(submissionId: string, files: SubmittedFile[]) {
    setBusyId(submissionId); setError("");
    try {
      for (const file of files.filter((entry) => entry.file_kind === "distribution" && entry.malware_scan_status !== "clean")) {
        await scanPrivateFile(file.id, { retryScan: true });
      }
      await refresh();
    } catch (scanError) { setError(errorMessage(scanError)); }
    finally { setBusyId(""); }
  }
  async function removeListing(productId: string, name: string) {
    if (!supabase || !window.confirm(`Remove “${name}” from the Softish Store? It will disappear from public browsing. Product files, release history, and purchase records are retained. This action cannot be undone from the dashboard.`)) return;
    setBusyId(productId); setError("");
    const { error: actionError } = await supabase.functions.invoke("manage-publisher-listing", { body: { action: "remove", productId } });
    if (actionError) setError(await functionErrorMessage(actionError)); else await refresh();
    setBusyId("");
  }
  return <main className="dashboard-page page-frame"><div className="dashboard-heading"><div><span className="eyebrow eyebrow--rule">Publisher dashboard</span><h1>Your products</h1><p>Check a submission’s progress, update a live listing or manage a release.</p></div><div className="publisher-dashboard-actions"><Link className="button button--outline" to="/publisher/payments">Payment setup</Link><Link className="button button--primary" to="/publish"><Plus size={16} /> Share a product</Link></div></div>
    {error && <p className="form-alert form-alert--error">{error}</p>}
    {loading ? <div className="loading-state"><LoaderCircle className="spin" /> Loading your products…</div> : submissions.length === 0 ? <div className="publisher-empty"><span className="eyebrow">Nothing here yet</span><h2>Your first product can start here.</h2><p>Send in a game or app you have the rights to share. We’ll check its files and details before an eligible listing goes live.</p><Link className="button button--primary" to="/publish">Share your first product <ArrowRight size={16} /></Link></div> : <div className="submission-list">{submissions.map((submission) => {
      const attachedFiles = files.filter((file) => file.submission_id === submission.id);
      const distributionFiles = attachedFiles.filter((file) => file.file_kind === "distribution");
      const attachedArtwork = attachedFiles.filter((file) => file.file_kind !== "distribution");
      const product = publisherProducts[submission.id];
      return <article className="submission-card" key={submission.id}>
        <div className="submission-card__top"><div><span className="eyebrow">{submission.product_type === "game" ? "Game" : "Software"} · Submitted {displayDate(submission.created_at)}</span><h2>{submission.product_name}</h2><p>{submission.publisher_name} · {submission.category}</p></div><span className={`status-pill status-pill--${submission.status}`}>{statusLabel(submission.status)}</span></div>
        <div className="submission-card__meta"><span>{distributionFiles.length} {distributionFiles.length === 1 ? "download file" : "download files"}{attachedArtwork.length ? ` · ${attachedArtwork.length} image${attachedArtwork.length === 1 ? "" : "s"}` : ""}</span><span>Updated {displayDate(submission.updated_at)}</span><span>{submission.official_website ? <a href={submission.official_website} target="_blank" rel="noreferrer">Product website <ArrowUpRight size={12} /></a> : "No product website added"}</span></div>
        {attachedFiles.length > 0 && <div className="submission-file-list">{attachedFiles.map((file) => <span key={file.id}>{file.file_kind === "distribution" ? <FileArchive size={14} /> : <ImageIcon size={14} />}{file.file_kind === "distribution" ? "" : `${fileKindLabel(file.file_kind)} · `}{file.original_filename}<small>{readableSize(file.byte_size)} · {file.file_kind !== "distribution" ? "Private until the listing is ready" : fileValidationLabel(file)}</small></span>)}</div>}
        {submission.rejection_reason && <div className="rejection-note"><strong>What needs changing</strong><p>{submission.rejection_reason}</p></div>}
        {submission.status === "approved" && product && <>
          <p className={`publisher-listing-state${product.status !== "active" ? " publisher-listing-state--removed" : ""}`}>{product.status === "active" ? "Live in the store" : product.status === "removed" ? "No longer shown in the store" : "Temporarily unavailable"}</p>
          {product.status === "active" && <div className="publisher-listing-actions">
            {product.pricing_status === "free" && <Link className="button button--outline button--small" to={`/publisher/releases/${product.id}`}>Manage releases <ArrowRight size={14} /></Link>}
            <PublishedListingEditor key={submission.updated_at} productId={product.id} submission={submission} onSaved={() => void refresh()} />
            <button className="button button--outline button--small publisher-listing-remove" type="button" disabled={busyId === product.id} onClick={() => void removeListing(product.id, submission.product_name)}><Trash2 size={14} />{busyId === product.id ? "Removing…" : "Delete listing"}</button>
          </div>}
        </>}
        {["draft", "uploading", "rejected"].includes(submission.status) && <><Link className="text-link submission-continue" to={"/publish?draft=" + submission.id}>Continue this submission <ArrowRight size={14} /></Link><SubmissionEditor submission={submission} onSaved={() => void refresh()} /></>}
        {submission.status === "pending_review" && <><p className="submission-scan-note">Files are private until every distribution package finishes screening and the listing checks pass.</p><div className="publisher-listing-actions"><button className="button button--outline button--small" disabled={busyId === submission.id} onClick={() => void resumePrivateScan(submission.id, distributionFiles)}>{busyId === submission.id ? "Checking files…" : "Resume private scan"}</button><button className="button button--outline button--small" disabled={busyId === submission.id} onClick={() => void withdraw(submission.id)}>Withdraw pending submission</button></div></>}
      </article>;
    })}</div>}
  </main>;
}

function PublishedListingEditor({ productId, submission, onSaved }: { productId: string; submission: Submission; onSaved: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pricingStatus, setPricingStatus] = useState(submission.pricing_status);
  const [operatingSystems, setOperatingSystems] = useState(submission.operating_systems);
  const categories = submission.product_type === "game" ? gameGenres : softwareCategories;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    setError("");
    const form = new FormData(event.currentTarget);
    const externalCheckoutUrl = pricingStatus === "paid" ? normalizeGumroadProductUrl(String(form.get("external_checkout_url") ?? "")) : null;
    if (pricingStatus === "paid" && !externalCheckoutUrl) { setError("Add a valid HTTPS Gumroad product page for paid listings."); return; }
    if (!operatingSystems.length) { setError("Choose at least one supported operating system."); return; }
    setBusy(true);
    const { error: updateError } = await supabase.functions.invoke("manage-publisher-listing", {
      body: {
        action: "update",
        productId,
        listing: {
          publisherName: String(form.get("publisher_name")).trim(),
          contactEmail: String(form.get("contact_email")).trim(),
          name: String(form.get("product_name")).trim(),
          category: String(form.get("category")),
          shortDescription: String(form.get("short_description")).trim(),
          description: String(form.get("description")).trim(),
          version: String(form.get("version")).trim(),
          operatingSystems,
          license: String(form.get("license")).trim(),
          licenseType: String(form.get("license_type")),
          officialWebsite: String(form.get("official_website")).trim() || null,
          pricingStatus,
          externalCheckoutUrl,
        },
      },
    });
    if (updateError) setError(await functionErrorMessage(updateError)); else onSaved();
    setBusy(false);
  }

  function toggleOperatingSystem(system: string) {
    setOperatingSystems((current) => current.includes(system) ? current.filter((item) => item !== system) : [...current, system]);
  }

  return <details className="submission-edit publisher-listing-editor">
    <summary>Edit product details <ChevronDown size={15} /></summary>
    <form className="publisher-form publisher-form--compact" onSubmit={(event) => void save(event)}>
      <div className="form-grid">
        <label>Publisher or studio<input name="publisher_name" required maxLength={120} defaultValue={submission.publisher_name} /></label>
        <label>Contact email<input name="contact_email" required type="email" defaultValue={submission.contact_email} /></label>
        <label>Product name<input name="product_name" required maxLength={160} defaultValue={submission.product_name} /></label>
        <label>Category<select name="category" defaultValue={submission.category}>{categories.map((category) => <option key={category}>{category}</option>)}</select></label>
        <label className="form-grid__full">A short introduction<textarea name="short_description" required minLength={20} maxLength={240} rows={3} defaultValue={submission.short_description} /></label>
        <label className="form-grid__full">More about your product<textarea name="description" required minLength={40} maxLength={8000} rows={5} defaultValue={submission.description} /></label>
        <label>Version<input name="version" required maxLength={80} defaultValue={submission.version} /></label>
        <label>License<input name="license" required maxLength={160} defaultValue={submission.license} /></label>
        <label>License type<select name="license_type" defaultValue={submission.license_type}>{LICENSE_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label>Availability<select name="pricing_status" value={pricingStatus} onChange={(event) => setPricingStatus(event.target.value as Submission["pricing_status"])}><option value="free">Free</option><option value="paid">Paid · Gumroad checkout</option><option value="unlisted">Listing only</option></select></label>
        <fieldset className="listing-os-fieldset form-grid__full"><legend>Supported operating systems</legend>{OPERATING_SYSTEMS.map((system) => <label key={system}><input type="checkbox" checked={operatingSystems.includes(system)} onChange={() => toggleOperatingSystem(system)} />{system}</label>)}</fieldset>
        {pricingStatus === "paid" && <label className="form-grid__full">Gumroad product page<input name="external_checkout_url" required type="url" defaultValue={submission.external_checkout_url ?? ""} placeholder="https://yourname.gumroad.com/l/product" /><small>Buyers pay and download from Gumroad.</small></label>}
        <label className="form-grid__full">Product website<input name="official_website" type="url" defaultValue={submission.official_website ?? ""} placeholder="https://example.com" /></label>
      </div>
      {error && <p className="form-alert form-alert--error" role="alert">{error}</p>}
      <button className="button button--primary button--small" disabled={busy}>{busy ? "Saving…" : "Save changes"}</button>
    </form>
  </details>;
}

export function AdminModerationPage() {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [files, setFiles] = useState<SubmittedFile[]>([]);
  const [logs, setLogs] = useState<ModerationLog[]>([]);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");
  useDocumentTitle("Moderation queue");

  const refresh = useCallback(async (showLoading = true) => {
    if (!supabase || !userId) { if (showLoading) { setLoading(false); setAuthorized(false); } return; }
    if (showLoading) { setLoading(true); setError(""); }
    try {
      const result = await requestModerationRecords(userId);
      setAuthorized(result.authorized); setSubmissions(result.submissions); setFiles(result.files); setLogs(result.logs); setError(result.error);
    } catch (requestError) {
      setAuthorized(false); setSubmissions([]); setFiles([]); setLogs([]); setError(errorMessage(requestError));
    } finally { setLoading(false); }
  }, [userId]);

  useEffect(() => {
    if (!userId || !supabase) return;
    let active = true;
    void requestModerationRecords(userId).then((result) => {
      if (!active) return;
      setAuthorized(result.authorized); setSubmissions(result.submissions); setFiles(result.files); setLogs(result.logs); setError(result.error); setLoading(false);
    }, (requestError: unknown) => {
      if (!active) return;
      setAuthorized(false); setSubmissions([]); setFiles([]); setLogs([]); setError(errorMessage(requestError)); setLoading(false);
    });
    return () => { active = false; };
  }, [userId]);

  async function moderate(submissionId: string, action: "reject" | "suspend" | "remove") {
    if (!supabase) return;
    const reason = reasons[submissionId] ?? "";
    if (action === "reject" && reason.trim().length < 5) { setError("Please add a short reason before rejecting this submission."); return; }
    setBusyId(submissionId); setError("");
    const { error: actionError } = await supabase.functions.invoke("moderate-submission", { body: { submissionId, action, reason: reason.trim() || null } });
    if (actionError) setError(actionError.message); else await refresh();
    setBusyId("");
  }

    if (authorized === false && !loading) return <main className="dashboard-page page-frame"><span className="eyebrow eyebrow--rule">Restricted area</span><h1>This page is for administrators.</h1><p>Your account doesn’t have access to the Softish review tools.</p>{error && <p className="form-alert form-alert--error">{error}</p>}<Link className="button button--outline" to="/publisher">Back to your publisher dashboard</Link></main>;
  return <main className="admin-page page-frame"><div className="dashboard-heading"><div><span className="eyebrow eyebrow--rule">Administrator workspace</span><h1>Product reviews</h1><p>Review submissions and the private files attached to them.</p></div><div className="admin-page__actions"><Link className="button button--outline button--small" to="/admin/advertising">Ad reports</Link><span className="admin-seal"><LockKeyhole size={16} /> Administrator access</span></div></div>{error && <p className="form-alert form-alert--error">{error}</p>}{loading ? <div className="loading-state"><LoaderCircle className="spin" /> Loading submissions…</div> : <><div className="submission-list">{submissions.map((submission) => {
      const attachedFiles = files.filter((file) => file.submission_id === submission.id);

      return <article className="submission-card admin-submission" key={submission.id}><div className="submission-card__top"><div><span className="eyebrow">{submission.product_type} · {submission.category} · {displayDate(submission.created_at)}</span><h2>{submission.product_name}</h2><p>{submission.publisher_name} · <a href={`mailto:${submission.contact_email}`}>{submission.contact_email}</a></p></div><span className={`status-pill status-pill--${submission.status}`}>{statusLabel(submission.status)}</span></div><p className="admin-description">{submission.short_description}</p><details className="admin-inspection"><summary>Inspect submission <ChevronDown size={15} /></summary><div className="admin-inspection__grid"><div><strong>Description</strong><p>{submission.description}</p></div><div><strong>Distribution details</strong><p>Version {submission.version} · {submission.operating_systems.join(", ")}</p><p>{submission.license} · {submission.license_type}</p>{submission.official_website && <a href={submission.official_website} target="_blank" rel="noreferrer">Official website <ArrowUpRight size={13} /></a>}</div><div><strong>Rights declaration</strong><p>{submission.status === "pending_review" || submission.status === "under_review" || submission.status === "approved" ? "Confirmed at submission" : "Not submitted"}</p></div></div><div className="admin-files"><strong>Uploaded file metadata</strong>{attachedFiles.length ? attachedFiles.map((file) => <div key={file.id} className="admin-file"><span>{file.file_kind === "distribution" ? <FileArchive size={15} /> : <ImageIcon size={15} />}{fileKindLabel(file.file_kind)} · {file.original_filename}</span><small>{readableSize(file.byte_size)} · {file.content_type}</small><small>{fileIntegrityLabel(file)}</small><span className="status-pill status-pill--uploading">{fileValidationLabel(file)}</span>{file.file_kind !== "distribution" && file.previewUrl && <img className={`admin-media-preview${file.file_kind === "icon" ? " admin-media-preview--icon" : ""}`} src={file.previewUrl} alt={`${submission.product_name} ${fileKindLabel(file.file_kind).toLowerCase()} preview`} />}</div>) : <p>No files have passed server-side validation.</p>}</div></details>{submission.status === "pending_review" && <p className="admin-description">Legacy pending submissions may need their incomplete files removed and uploaded again. New eligible submissions publish after server-side format, signature, size, integrity and product checks.</p>}{(submission.status === "pending_review" || submission.status === "under_review") && <div className="moderation-actions moderation-actions--reject"><input aria-label={`Rejection reason for ${submission.product_name}`} placeholder="Reason required to reject" value={reasons[submission.id] ?? ""} onChange={(event) => setReasons((current) => ({ ...current, [submission.id]: event.target.value }))} /><button className="button button--outline button--small" disabled={busyId === submission.id} onClick={() => void moderate(submission.id, "reject")}>Reject</button></div>}{submission.status === "approved" && <div className="moderation-actions"><button className="button button--outline button--small" disabled={busyId === submission.id} onClick={() => void moderate(submission.id, "suspend")}>Suspend listing</button><button className="button button--outline button--small" disabled={busyId === submission.id} onClick={() => void moderate(submission.id, "remove")}>Remove listing</button></div>}</article>;
    })}</div>{!submissions.length && <div className="publisher-empty"><h2>No submissions are in the queue.</h2><p>Approved listings and recent moderation actions will appear here.</p></div>}<section className="audit-log"><span className="eyebrow">Review history</span><h2>Recent moderation actions</h2>{logs.length ? logs.map((log) => <div className="audit-row" key={log.id}><span>{log.action.replaceAll("_", " ")}</span><span>{log.submission_id ? `Submission ${log.submission_id.slice(0, 8)}` : "Listing action"}</span><span>{log.reason || "—"}</span><time>{displayDate(log.created_at)}</time></div>) : <p>No moderation actions have been recorded yet.</p>}</section></>}</main>;
}

