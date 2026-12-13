import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { validateUploadedImage } from "./file-validation.ts";

const PRIVATE_BUCKET = "submission-quarantine";
const PUBLIC_BUCKET = "published-product-banners";
type ArtworkKind = "banner" | "icon" | "screenshot";

export async function publishScannedSubmission(admin: SupabaseClient, submissionId: string) {
  const { data: submission, error: submissionError } = await admin.from("product_submissions")
    .select("pricing_status,external_checkout_url").eq("id", submissionId).maybeSingle();
  if (submissionError || !submission) throw new Error("Submission details could not be loaded.");
  if (submission.pricing_status === "paid" && (
    typeof submission.external_checkout_url !== "string"
    || !/^https:\/\/(?:[a-z0-9-]+\.)?gumroad\.com\/l\/[a-z0-9_-]+\/?$/i.test(submission.external_checkout_url)
  )) {
    throw new Error("Paid listings require a valid HTTPS Gumroad product page. This submission remains private.");
  }
  const { data: files, error: filesError } = await admin.from("submission_files")
    .select("storage_path,original_filename,sha256,file_kind,malware_scan_status,safety_status")
    .eq("submission_id", submissionId).order("created_at", { ascending: true });
  if (filesError) throw new Error("Validated submission files could not be loaded.");
  if (!(files ?? []).some((file) => file.file_kind === "distribution")) throw new Error("At least one distribution file is required.");
  if ((files ?? []).some((file) => file.malware_scan_status !== "clean" || file.safety_status !== "scanned")) {
    return { status: "scanning" as const, productId: null };
  }

  const promotedPaths: string[] = [];
  let bannerPath: string | null = null;
  let iconPath: string | null = null;
  const screenshotPaths: string[] = [];
  try {
    for (const file of files ?? []) {
      if (file.file_kind === "distribution") continue;
      if (!["banner", "icon", "screenshot"].includes(file.file_kind)) throw new Error("Unsupported artwork type.");
      const kind = file.file_kind as ArtworkKind;
      const { data: blob, error: downloadError } = await admin.storage.from(PRIVATE_BUCKET).download(file.storage_path);
      if (downloadError || !blob) throw new Error(`The private ${kind} image could not be read.`);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const verified = await validateUploadedImage(file.original_filename, bytes, kind);
      if (verified.sha256 !== file.sha256) throw new Error(`The ${kind} image no longer matches its validated hash.`);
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

    const { data, error } = await admin.rpc("auto_approve_scanned_submission", {
      _submission_id: submissionId,
      _banner_path: bannerPath,
      _icon_path: iconPath,
      _screenshot_paths: screenshotPaths,
    });
    if (error) throw new Error("All scans passed, but the listing could not be published. It remains private.");
    return { status: "approved" as const, productId: data as string };
  } catch (error) {
    if (promotedPaths.length) await admin.storage.from(PUBLIC_BUCKET).remove(promotedPaths);
    throw error;
  }
}
