import { clientsFor, isResponse, json } from "../_shared/http.ts";
import { safeOriginalFilename, validateUploadedBanner, validateUploadedFile } from "../_shared/file-validation.ts";

Deno.serve(async (request) => {
  const context = await clientsFor(request);
  if (isResponse(context)) return context;
  try {
    const body = await request.json();
    const submissionId = String(body.submissionId ?? "");
    const path = String(body.storagePath ?? "");
    const originalFilename = String(body.originalFilename ?? "");
    const fileKind = body.fileKind === undefined ? "distribution" : String(body.fileKind);
    if (!/^[0-9a-f-]{36}$/i.test(submissionId) || !safeOriginalFilename(originalFilename)) return json({ error: "Invalid submission or filename." }, 400);
    if (fileKind !== "distribution" && fileKind !== "banner") return json({ error: "Choose a valid file type." }, 400);
    if (!path.startsWith(`${context.user.id}/${submissionId}/`) || path.length > 500) return json({ error: "The storage path does not belong to this account and submission." }, 403);

    const { data: submission, error: submissionError } = await context.admin.from("product_submissions")
      .select("id,owner_id,status").eq("id", submissionId).eq("owner_id", context.user.id).maybeSingle();
    if (submissionError || !submission || !["draft", "uploading", "rejected"].includes(submission.status)) return json({ error: "This submission cannot accept files." }, 403);
    const { data: existingFiles, error: totalError } = await context.admin.from("submission_files").select("byte_size").eq("submission_id", submissionId);
    if (totalError) return json({ error: totalError.message }, 400);
    const { data: blob, error: downloadError } = await context.admin.storage.from("submission-quarantine").download(path);
    if (downloadError || !blob) return json({ error: "The uploaded object could not be read from quarantine storage." }, 400);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const storedSize = (existingFiles ?? []).reduce((sum, file) => sum + Number(file.byte_size), 0);
    if (storedSize + bytes.byteLength > 200 * 1024 * 1024) return json({ error: "A submission can include up to 200 MiB across all files." }, 413);
    const verified = fileKind === "banner"
      ? await validateUploadedBanner(originalFilename, bytes)
      : await validateUploadedFile(originalFilename, bytes);
    const { data: file, error: insertError } = await context.admin.from("submission_files").insert({
      submission_id: submissionId,
      owner_id: context.user.id,
      file_kind: fileKind,
      original_filename: originalFilename,
      storage_path: path,
      byte_size: verified.byteSize,
      content_type: verified.contentType,
      sha256: verified.sha256,
      safety_status: "quarantined",
      malware_scan_status: "not_configured",
    }).select("id,original_filename,byte_size,content_type,sha256,safety_status,malware_scan_status").single();
    if (insertError) return json({ error: insertError.message }, 409);
    return json({ file });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "File validation failed." }, 400);
  }
});
