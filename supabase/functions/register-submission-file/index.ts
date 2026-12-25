import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { clientsFor, isResponse, json } from "../_shared/http.ts";
import { safeOriginalFilename, validateUploadedImage, validateUploadedFile } from "../_shared/file-validation.ts";
import { assertClamAvAvailable } from "../_shared/clamav.ts";

Deno.serve(async (request) => {
  const context = await clientsFor(request);
  if (isResponse(context)) return context;
  try {
    await assertClamAvAvailable();
    const body = await request.json();
    const submissionId = String(body.submissionId ?? "");
    const path = String(body.storagePath ?? "");
    const originalFilename = String(body.originalFilename ?? "");
    const requestedKind = body.fileKind === undefined ? "distribution" : String(body.fileKind);
    let fileKind: "distribution" | "banner" | "icon" | "screenshot";
    if (requestedKind === "distribution" || requestedKind === "banner" || requestedKind === "icon" || requestedKind === "screenshot") fileKind = requestedKind;
    else return json({ error: "Choose a valid file type." }, 400);
    if (!/^[0-9a-f-]{36}$/i.test(submissionId) || !safeOriginalFilename(originalFilename)) return json({ error: "Invalid submission or filename." }, 400);
    if (!path.startsWith(`${context.user.id}/${submissionId}/`) || path.length > 500) return json({ error: "The storage path does not belong to this account and submission." }, 403);

    const { data: submission, error: submissionError } = await context.admin.from("product_submissions")
      .select("id,owner_id,status,operating_systems,private_scan_consent_at").eq("id", submissionId).eq("owner_id", context.user.id).maybeSingle();
    if (submissionError || !submission || !["draft", "uploading", "rejected"].includes(submission.status)) return json({ error: "This submission cannot accept files." }, 403);
    if (!submission.private_scan_consent_at) return json({ error: "Accept the private malware-screening terms before uploading." }, 400);
    const requestedSystems = body.supportedSystems === undefined ? (submission.operating_systems ?? []) : body.supportedSystems;
    const supportedSystems = Array.isArray(requestedSystems) ? [...new Set(requestedSystems)] : [];
    const allowedSystems = ["Windows", "macOS", "Linux"];
    if (fileKind === "distribution" && (!supportedSystems.length || supportedSystems.some((system) =>
      typeof system !== "string" || !allowedSystems.includes(system)))) {
      return json({ error: "Choose at least one declared operating system for this file." }, 400);
    }
    const { data: existingFiles, error: totalError } = await context.admin.from("submission_files")
      .select("byte_size,file_kind,storage_provider").eq("submission_id", submissionId);
    if (totalError) return json({ error: totalError.message }, 400);
    const matchingFiles = (existingFiles ?? []).filter((file) => file.file_kind === fileKind).length;
    if ((fileKind === "banner" || fileKind === "icon") && matchingFiles > 0) return json({ error: `Only one ${fileKind} can be attached to a listing.` }, 409);
    if (fileKind === "screenshot" && matchingFiles >= 8) return json({ error: "A listing can include up to eight screenshots." }, 409);
    const { data: blob, error: downloadError } = await context.admin.storage.from("submission-quarantine").download(path);
    if (downloadError || !blob) return json({ error: "The uploaded object could not be read from quarantine storage." }, 400);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const storedSize = (existingFiles ?? []).reduce((sum, file) => sum + Number(file.byte_size), 0);
    const configuredLimit = Number(Deno.env.get("B2_MAX_SUBMISSION_SIZE_BYTES"));
    const hasB2Distribution = (existingFiles ?? []).some((file) => file.file_kind === "distribution" && file.storage_provider === "b2");
    const maxSubmissionBytes = hasB2Distribution && Number.isSafeInteger(configuredLimit) && configuredLimit > 0
      ? configuredLimit
      : hasB2Distribution ? 20 * 1024 ** 3 : 200 * 1024 * 1024;
    if (storedSize + bytes.byteLength > maxSubmissionBytes) {
      return json({ error: `A submission can include up to ${Math.floor(maxSubmissionBytes / (1024 * 1024))} MiB across all files.` }, 413);
    }
    const verified = fileKind === "distribution"
      ? await validateUploadedFile(originalFilename, bytes)
      : await validateUploadedImage(originalFilename, bytes, fileKind);
    const { data: file, error: insertError } = await context.admin.from("submission_files").insert({
      submission_id: submissionId,
      owner_id: context.user.id,
      file_kind: fileKind,
      original_filename: originalFilename,
      storage_path: path,
      byte_size: verified.byteSize,
      content_type: verified.contentType,
      sha256: verified.sha256,
      safety_status: fileKind === "distribution" ? "quarantined" : "unverified",
      malware_scan_status: fileKind === "distribution" ? "pending" : "not_configured",
      supported_systems: fileKind === "distribution" ? supportedSystems : [],
    }).select("id,original_filename,byte_size,content_type,sha256,safety_status,malware_scan_status,supported_systems").single();
    if (insertError) {
      await context.admin.storage.from("submission-quarantine").remove([path]);
      return json({ error: insertError.message }, 409);
    }
    return json({ file });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "File validation failed." }, 400);
  }
});
