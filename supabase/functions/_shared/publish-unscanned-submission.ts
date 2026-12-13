import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { validateUploadedFile, validateUploadedImage } from "./file-validation.ts";

const PRIVATE_BUCKET = "submission-quarantine";
const PUBLIC_BUCKET = "published-product-banners";
type ArtworkKind = "banner" | "icon" | "screenshot";
type SubmissionFile = {
  owner_id: string;
  storage_path: string;
  original_filename: string;
  sha256: string;
  byte_size: number;
  file_kind: "distribution" | ArtworkKind;
  malware_scan_status: string;
  safety_status: string;
};

export async function publishUnscannedSubmission(admin: SupabaseClient, submissionId: string) {
  const { data: submission, error: submissionError } = await admin.from("product_submissions")
    .select("owner_id,status,pricing_status,external_checkout_url").eq("id", submissionId).maybeSingle();
  if (submissionError || !submission) throw new Error("Submission details could not be loaded.");
  if (submission.status !== "pending_review") throw new Error("This submission is not ready to publish.");
  if (submission.pricing_status === "paid" && (
    typeof submission.external_checkout_url !== "string"
    || !/^https:\/\/(?:[a-z0-9-]+\.)?gumroad\.com\/l\/[a-z0-9_-]+\/?$/i.test(submission.external_checkout_url)
  )) {
    throw new Error("Paid listings require a valid HTTPS Gumroad product page. This submission remains private.");
  }

  const { data: files, error: filesError } = await admin.from("submission_files")
    .select("owner_id,storage_path,original_filename,sha256,byte_size,file_kind,malware_scan_status,safety_status")
    .eq("submission_id", submissionId).order("created_at", { ascending: true });
  if (filesError) throw new Error("Submission files could not be loaded.");
  const submissionFiles = (files ?? []) as SubmissionFile[];
  if (!submissionFiles.some((file) => file.file_kind === "distribution")) throw new Error("At least one distribution file is required.");

  const promotedPaths: string[] = [];
  let bannerPath: string | null = null;
  let iconPath: string | null = null;
  const screenshotPaths: string[] = [];
  try {
    for (const file of submissionFiles) {
      if (file.owner_id !== submission.owner_id || !file.storage_path.startsWith(`${submission.owner_id}/${submissionId}/`)) {
        throw new Error("A submission file does not belong to its publisher account.");
      }
      const currentUnscanned = file.malware_scan_status === "not_configured" && file.safety_status === "unverified";
      const legacyScanned = file.malware_scan_status === "clean" && file.safety_status === "scanned";
      if (!currentUnscanned && !legacyScanned) throw new Error("A file has an incomplete or rejected legacy validation state.");

      const { data: blob, error: downloadError } = await admin.storage.from(PRIVATE_BUCKET).download(file.storage_path);
      if (downloadError || !blob) throw new Error("An uploaded file could not be read from private storage.");
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const verified = file.file_kind === "distribution"
        ? await validateUploadedFile(file.original_filename, bytes)
        : await validateUploadedImage(file.original_filename, bytes, file.file_kind);
      if (verified.sha256 !== file.sha256 || verified.byteSize !== Number(file.byte_size)) {
        throw new Error("An uploaded file no longer matches its validated size and SHA-256 hash.");
      }
      if (file.file_kind === "distribution") continue;

      const kind = file.file_kind as ArtworkKind;
      const extension = file.original_filename.split(".").at(-1)?.toLowerCase();
      const publicPath = `${submissionId}/${crypto.randomUUID()}.${extension}`;
      const { error: uploadError } = await admin.storage.from(PUBLIC_BUCKET).upload(publicPath, bytes, {
        contentType: verified.contentType,
        cacheControl: "3600",
        upsert: false,
      });
      if (uploadError) throw new Error(`Product artwork could not be published: ${uploadError.message}`);
      promotedPaths.push(publicPath);
      if (kind === "banner") bannerPath = publicPath;
      else if (kind === "icon") iconPath = publicPath;
      else screenshotPaths.push(publicPath);
    }

    const { data, error } = await admin.rpc("publish_unscanned_submission", {
      _submission_id: submissionId,
      _banner_path: bannerPath,
      _icon_path: iconPath,
      _screenshot_paths: screenshotPaths,
    });
    if (error) throw new Error("File validation passed, but the listing could not be published. It remains private.");
    return { status: "approved" as const, productId: data as string };
  } catch (error) {
    if (promotedPaths.length) await admin.storage.from(PUBLIC_BUCKET).remove(promotedPaths);
    throw error;
  }
}
