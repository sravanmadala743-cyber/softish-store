import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { scanWithClamAv } from "./clamav.ts";
import { validateUploadedImage, validateUploadedFile } from "./file-validation.ts";
import { publishScannedSubmission } from "./publish-scanned-submission.ts";

const QUARANTINE_BUCKET = "submission-quarantine";

type ScanFile = {
  id: string;
  submission_id: string;
  owner_id: string;
  file_kind: string;
  storage_path: string;
  original_filename: string;
  sha256: string;
  malware_scan_status: string;
};

type ScanSubmission = { id: string; status: string };
type VerifiedUpload = { sha256: string; byteSize: number; contentType: string };

async function readScanTarget(admin: SupabaseClient, fileId: string, ownerId: string) {
  const { data: file, error: fileError } = await admin.from("submission_files")
    .select("id,submission_id,owner_id,file_kind,storage_path,original_filename,sha256,malware_scan_status")
    .eq("id", fileId).eq("owner_id", ownerId).maybeSingle();
  if (fileError || !file) throw new Error("The private scan target could not be loaded.");
  const { data: submission, error: submissionError } = await admin.from("product_submissions")
    .select("id,status").eq("id", file.submission_id).eq("owner_id", ownerId).maybeSingle();
  if (submissionError || !submission) throw new Error("The private scan submission could not be loaded.");
  return { file: file as ScanFile, submission: submission as ScanSubmission };
}

async function finishFailedScan(admin: SupabaseClient, fileId: string, message: string) {
  const { error } = await admin.from("submission_files").update({
    malware_scan_status: "error",
    safety_status: "quarantined",
    scan_engine_count: null,
    scan_detected_count: null,
    scan_engine_version: null,
    scan_completed_at: new Date().toISOString(),
  }).eq("id", fileId).eq("malware_scan_status", "pending");
  if (error) throw new Error(`${message} The file remains quarantined.`);
}

async function rejectPendingSubmission(admin: SupabaseClient, submissionId: string, fileId: string, detected: boolean) {
  const { error } = await admin.rpc("auto_reject_scanned_submission", {
    _submission_id: submissionId,
    _file_id: fileId,
    _detected: detected,
  });
  if (error) throw new Error("The failed scan could not update the submission status.");
}

async function quarantineAfterValidationFailure(
  admin: SupabaseClient,
  file: ScanFile,
  submission: ScanSubmission,
  message: string,
) {
  await finishFailedScan(admin, file.id, message);
  if (submission.status === "pending_review") {
    await rejectPendingSubmission(admin, submission.id, file.id, false);
  }
  return { status: "error" as const };
}

export async function processPrivateScan(admin: SupabaseClient, fileId: string, ownerId: string) {
  let { file, submission } = await readScanTarget(admin, fileId, ownerId);

  if (file.malware_scan_status === "infected" || file.malware_scan_status === "error") {
    if (submission.status === "pending_review") {
      await rejectPendingSubmission(admin, submission.id, file.id, file.malware_scan_status === "infected");
    }
    return { status: file.malware_scan_status as "infected" | "error" };
  }

  if (file.malware_scan_status === "pending") {
    const { data: claimed, error: claimError } = await admin.rpc("claim_submission_file_scan", { _file_id: file.id });
    if (claimError) throw new Error("The file scan could not be claimed.");
    if (claimed !== true) return { status: "pending" as const };

    try {
      const { data: blob, error: downloadError } = await admin.storage.from(QUARANTINE_BUCKET).download(file.storage_path);
      if (downloadError || !blob) {
        return await quarantineAfterValidationFailure(admin, file, submission, "The quarantined file could not be read for scanning.");
      }
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let verified: VerifiedUpload;
      try {
        verified = file.file_kind === "distribution"
          ? await validateUploadedFile(file.original_filename, bytes)
          : await validateUploadedImage(file.original_filename, bytes, file.file_kind as "banner" | "icon" | "screenshot");
      } catch {
        return await quarantineAfterValidationFailure(admin, file, submission, "The quarantined file failed server-side validation.");
      }
      if (verified.sha256 !== file.sha256) {
        return await quarantineAfterValidationFailure(admin, file, submission, "The quarantined file no longer matches its registered hash.");
      }

      const result = await scanWithClamAv(bytes);
      if (result.sha256 !== file.sha256) {
        return await quarantineAfterValidationFailure(admin, file, submission, "The scanner did not confirm the registered file hash.");
      }
      const now = new Date().toISOString();
      const { error: updateError } = await admin.from("submission_files").update({
        malware_scan_status: result.verdict,
        safety_status: result.verdict === "clean" ? "scanned" : result.verdict === "infected" ? "rejected" : "quarantined",
        scan_engine_count: 1,
        scan_detected_count: result.verdict === "clean" ? 0 : result.verdict === "infected" ? 1 : null,
        scan_engine_version: result.engineVersion,
        scan_completed_at: now,
      }).eq("id", file.id).eq("malware_scan_status", "pending");
      if (updateError) throw new Error("The ClamAV result could not be saved. The file remains quarantined.");
      file = { ...file, malware_scan_status: result.verdict };
    } catch (error) {
      const { error: releaseError } = await admin.from("submission_files").update({ scan_started_at: null })
        .eq("id", file.id).eq("malware_scan_status", "pending");
      if (releaseError) throw new Error("The ClamAV request failed and its retry lease could not be released.");
      throw error;
    }
    ({ file, submission } = await readScanTarget(admin, fileId, ownerId));

    if (file.malware_scan_status === "infected" || file.malware_scan_status === "error") {
      if (submission.status === "pending_review") {
        await rejectPendingSubmission(admin, submission.id, file.id, file.malware_scan_status === "infected");
      }
      return { status: file.malware_scan_status as "infected" | "error" };
    }
  }

  if (file.malware_scan_status === "clean" && submission.status === "pending_review") {
    const result = await publishScannedSubmission(admin, submission.id);
    return { status: result.status, productId: result.productId };
  }
  return { status: file.malware_scan_status };
}
