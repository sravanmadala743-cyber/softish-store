import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { validateUploadedFile, validateUploadedImage } from "./file-validation.ts";
import { createB2Client, getB2Configuration, validateB2Object } from "./b2.ts";
import { isOwnedB2ObjectKey } from "./b2-object-validation.mjs";

const PRIVATE_BUCKET = "submission-quarantine";
const PUBLIC_BUCKET = "published-product-banners";
type ArtworkKind = "banner" | "icon" | "screenshot";
type SubmissionFile = {
  owner_id: string;
  storage_path: string;
  storage_provider: "supabase" | "b2";
  storage_etag: string | null;
  original_filename: string;
  sha256: string | null;
  byte_size: number;
  file_kind: "distribution" | ArtworkKind;
  supported_systems: string[] | null;
  malware_scan_status: string;
  safety_status: string;
};

export async function publishUnscannedSubmission(admin: SupabaseClient, submissionId: string) {
  const { data: submission, error: submissionError } = await admin.from("product_submissions")
    .select("owner_id,status,pricing_status,external_checkout_url,operating_systems").eq("id", submissionId).maybeSingle();
  if (submissionError || !submission) throw new Error("Submission details could not be loaded.");
  if (submission.status !== "pending_review") throw new Error("This submission is not ready to publish.");
  if (submission.pricing_status === "paid" && (
    typeof submission.external_checkout_url !== "string"
    || !/^https:\/\/(?:[a-z0-9-]+\.)?gumroad\.com\/l\/[a-z0-9_-]+\/?$/i.test(submission.external_checkout_url)
  )) {
    throw new Error("Paid listings require a valid HTTPS Gumroad product page. This submission remains private.");
  }

  const { data: files, error: filesError } = await admin.from("submission_files")
    .select("owner_id,storage_path,storage_provider,storage_etag,original_filename,sha256,byte_size,file_kind,supported_systems,malware_scan_status,safety_status")
    .eq("submission_id", submissionId).order("created_at", { ascending: true });
  if (filesError) throw new Error("Submission files could not be loaded.");
  const submissionFiles = (files ?? []) as SubmissionFile[];
  if (!submissionFiles.some((file) => file.file_kind === "distribution")) throw new Error("At least one distribution file is required.");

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
      if (file.storage_provider === "supabase" && !file.storage_path.startsWith(`${submission.owner_id}/${submissionId}/`)) {
        throw new Error("A Supabase file path does not belong to its publisher submission.");
      }
      if (file.storage_provider === "b2" && !isOwnedB2ObjectKey(file.storage_path, submission.owner_id, submissionId)) {
        throw new Error("A B2 object key does not belong to its publisher submission.");
      }
      const currentUnscanned = file.malware_scan_status === "not_configured" && file.safety_status === "unverified";
      const legacyScanned = file.malware_scan_status === "clean" && file.safety_status === "scanned";
      if (!currentUnscanned && !legacyScanned) throw new Error("A file has an incomplete or rejected legacy validation state.");
      if (file.file_kind === "distribution" && (file.supported_systems ?? []).some((system) =>
        !submission.operating_systems?.includes(system))) {
        throw new Error(`The platform tags for ${file.original_filename} must match the product's supported operating systems.`);
      }

      if (file.storage_provider === "b2") {
        if (file.file_kind !== "distribution" || !b2Config || !b2Client || !file.storage_etag || file.sha256 !== null) {
          throw new Error("A B2 distribution file has incomplete storage verification metadata.");
        }
        const verified = await validateB2Object(b2Client, b2Config, {
          key: file.storage_path,
          ownerId: submission.owner_id,
          submissionId,
          filename: file.original_filename,
          expectedSize: Number(file.byte_size),
          expectedEtag: file.storage_etag,
        });
        if (verified.byteSize !== Number(file.byte_size)) throw new Error("The B2 object size changed after upload validation.");
        continue;
      }
      if (file.storage_provider !== "supabase") throw new Error("The file uses an unsupported storage provider.");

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
