import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { validateUploadedImage, validateUploadedFile } from "./file-validation.ts";
import { createB2Client, getB2Configuration, validateB2Object } from "./b2.ts";
import { isOwnedB2ObjectKey } from "./b2-object-validation.mjs";

const PRIVATE_BUCKET = "submission-quarantine";
const PUBLIC_BUCKET = "published-product-banners";
type ArtworkKind = "banner" | "icon" | "screenshot";

export async function publishVerifiedSubmission(admin: SupabaseClient, submissionId: string) {
  const { data: submission, error: submissionError } = await admin.from("product_submissions")
    .select("owner_id,status,pricing_status,external_checkout_url,operating_systems,private_scan_consent_at,rights_confirmed")
    .eq("id", submissionId).maybeSingle();
  if (submissionError || !submission || submission.status !== "pending_review") throw new Error("Submission is not ready for automatic publication.");
  if (!submission.rights_confirmed || !submission.private_scan_consent_at) throw new Error("Publisher rights and scan consent are required.");
  if (submission.pricing_status === "paid" && (typeof submission.external_checkout_url !== "string"
    || !/^https:\/\/(?:[a-z0-9-]+\.)?gumroad\.com\/l\/[a-z0-9_-]+\/?$/i.test(submission.external_checkout_url))) {
    throw new Error("Paid listings require a valid HTTPS Gumroad product page.");
  }
  const { data: files, error: filesError } = await admin.from("submission_files")
    .select("owner_id,storage_path,storage_provider,storage_etag,original_filename,sha256,scan_sha256,byte_size,file_kind,supported_systems,malware_scan_status,safety_status,scan_engine_count,scan_detected_count,scan_engine_version,scan_started_at,scan_completed_at")
    .eq("submission_id", submissionId).order("created_at", { ascending: true });
  if (filesError) throw new Error("Submission files could not be loaded.");
  const submissionFiles = files ?? [];
  const distributionFiles = submissionFiles.filter((file) => file.file_kind === "distribution");
  if (!distributionFiles.length) throw new Error("At least one distribution file is required.");
  if (distributionFiles.some((file) => file.malware_scan_status !== "clean" || file.safety_status !== "scanned"
    || file.scan_engine_count !== 1 || file.scan_detected_count !== 0 || !file.scan_engine_version
    || !file.scan_started_at || !file.scan_completed_at || !/^[0-9a-f]{64}$/.test(file.scan_sha256 ?? ""))) {
    return { status: "scanning" as const, productId: null };
  }

  const promotedPaths: string[] = [];
  const b2Files = submissionFiles.filter((file) => file.storage_provider === "b2");
  const b2Config = b2Files.length ? getB2Configuration() : null;
  const b2Client = b2Config ? createB2Client(b2Config) : null;
  let bannerPath: string | null = null;
  let iconPath: string | null = null;
  const screenshotPaths: string[] = [];
  try {
    for (const file of submissionFiles) {
      if (file.owner_id !== submission.owner_id) throw new Error("A submission file does not belong to its publisher account.");
      if (file.file_kind === "distribution" && (!file.supported_systems?.length
        || file.supported_systems.some((system: string) => !submission.operating_systems?.includes(system)))) {
        throw new Error(`The platform tags for ${file.original_filename} must match the product's supported operating systems.`);
      }
      if (file.storage_provider === "b2") {
        if (file.file_kind !== "distribution" || !b2Config || !b2Client || !file.storage_etag
          || file.sha256 !== null || !isOwnedB2ObjectKey(file.storage_path, submission.owner_id, submissionId)) {
          throw new Error("A B2 distribution file has incomplete ownership or storage verification metadata.");
        }
        const verified = await validateB2Object(b2Client, b2Config, {
          key: file.storage_path, ownerId: submission.owner_id, submissionId,
          filename: file.original_filename, expectedSize: Number(file.byte_size), expectedEtag: file.storage_etag,
        });
        if (verified.byteSize !== Number(file.byte_size)) throw new Error("The B2 object size changed after upload validation.");
        continue;
      }
      if (file.storage_provider !== "supabase" || !file.storage_path.startsWith(`${submission.owner_id}/${submissionId}/`)) {
        throw new Error("A Supabase file path does not belong to its publisher submission.");
      }
      const { data: blob, error: downloadError } = await admin.storage.from(PRIVATE_BUCKET).download(file.storage_path);
      if (downloadError || !blob) throw new Error("An uploaded file could not be read from private storage.");
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const verified = file.file_kind === "distribution"
        ? await validateUploadedFile(file.original_filename, bytes)
        : await validateUploadedImage(file.original_filename, bytes, file.file_kind as ArtworkKind);
      if (verified.byteSize !== Number(file.byte_size)
        || (file.file_kind === "distribution" ? verified.sha256 !== file.scan_sha256 : verified.sha256 !== file.sha256)) {
        throw new Error("A submitted file no longer matches its validated content hash.");
      }
      if (file.file_kind === "distribution") continue;
      if (!["banner", "icon", "screenshot"].includes(file.file_kind)) throw new Error("Unsupported artwork type.");
      const kind = file.file_kind as ArtworkKind;
      const extension = file.original_filename.split(".").at(-1)?.toLowerCase();
      const publicPath = `${submissionId}/${crypto.randomUUID()}.${extension}`;
      const { error: uploadError } = await admin.storage.from(PUBLIC_BUCKET).upload(publicPath, bytes, {
        contentType: verified.contentType, cacheControl: "3600", upsert: false,
      });
      if (uploadError) throw new Error(`Product artwork could not be published: ${uploadError.message}`);
      promotedPaths.push(publicPath);
      if (kind === "banner") bannerPath = publicPath;
      else if (kind === "icon") iconPath = publicPath;
      else screenshotPaths.push(publicPath);
    }

    const { data, error } = await admin.rpc("publish_verified_submission", {
      _submission_id: submissionId, _banner_path: bannerPath, _icon_path: iconPath, _screenshot_paths: screenshotPaths,
    });
    if (error) throw new Error("Private scan checks passed, but the listing could not be published.");
    await admin.from("moderation_logs").update({
      reason: "ClamAV scan completed with no detections. This reduces known-threat risk but is not a safety guarantee.",
      details: { provider: "clamav", malware_scanned: true, scan_engine: "ClamAV", scan_engine_count: 1 },
    }).eq("submission_id", submissionId).eq("action", "auto_published");
    return { status: "approved" as const, productId: data as string };
  } catch (error) {
    if (promotedPaths.length) await admin.storage.from(PUBLIC_BUCKET).remove(promotedPaths);
    throw error;
  }
}
