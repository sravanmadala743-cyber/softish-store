import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { clientsFor, isResponse, json } from "../_shared/http.ts";
import { safeOriginalFilename } from "../_shared/file-validation.ts";
import {
  abortB2MultipartUpload,
  completeB2MultipartUpload,
  createB2Client,
  createB2MultipartUpload,
  deleteB2Object,
  getB2Configuration,
  isMissingUpload,
  listAllB2Parts,
  signB2Parts,
  validateB2Object,
} from "../_shared/b2.ts";
import { calculateB2PartSize, isOwnedB2ObjectKey } from "../_shared/b2-object-validation.mjs";

type UploadSession = {
  id: string;
  submission_id: string;
  owner_id: string;
  object_key: string;
  upload_id: string;
  original_filename: string;
  expected_size: number;
  part_size: number;
  last_modified_ms: number;
  expires_at: string;
  completed_at: string | null;
  supported_systems: string[];
  file_kind: "distribution" | "patch";
};

const ALLOWED_SYSTEMS = ["Windows", "macOS", "Linux"] as const;

async function acceptsUploadForSubmission(admin: SupabaseClient, submissionId: string, ownerId: string, fileKind: "distribution" | "patch") {
  const { data: submission, error } = await admin.from("product_submissions")
    .select("id,status,unscanned_upload_confirmed_at").eq("id", submissionId).eq("owner_id", ownerId).maybeSingle();
  if (error || !submission) return false;
  if (["draft", "uploading", "rejected"].includes(submission.status)) {
    return fileKind === "distribution" && Boolean(submission.unscanned_upload_confirmed_at);
  }
  if (submission.status !== "approved") return false;
  const { data: product } = await admin.from("products").select("id")
    .eq("submission_id", submissionId).eq("owner_id", ownerId).eq("status", "active").maybeSingle();
  return Boolean(product);
}

function parseSupportedSystems(value: unknown, available: string[]) {
  const requested = value === undefined ? available : value;
  if (!Array.isArray(requested) || requested.length < 1 || requested.some((item) => typeof item !== "string")) return null;
  const systems = [...new Set(requested as string[])];
  if (systems.some((system) => !(ALLOWED_SYSTEMS as readonly string[]).includes(system) || !available.includes(system))) return null;
  return systems;
}

function errorResponse(message: string, status = 400, code?: string) {
  return json({ error: message, ...(code ? { code } : {}) }, status);
}

function getAction(body: Record<string, unknown>) {
  const action = body.action;
  return typeof action === "string" ? action : "";
}

async function loadOwnedSession(admin: SupabaseClient, sessionId: unknown, ownerId: string) {
  if (typeof sessionId !== "string" || !/^[0-9a-f-]{36}$/i.test(sessionId)) return null;
  const { data, error } = await admin.from("b2_upload_sessions").select("*").eq("id", sessionId).eq("owner_id", ownerId).maybeSingle();
  if (error) throw new Error("The upload session could not be checked.");
  return data as UploadSession | null;
}

async function cleanupExpired(admin: SupabaseClient, client: ReturnType<typeof createB2Client>, config: ReturnType<typeof getB2Configuration>) {
  const { data } = await admin.from("b2_upload_sessions")
    .select("id,object_key,upload_id,completed_at").lte("expires_at", new Date().toISOString()).limit(25);
  for (const session of data ?? []) {
    try {
      const { data: attachedFile } = await admin.from("submission_files").select("id")
        .eq("storage_provider", "b2").eq("storage_path", session.object_key).maybeSingle();
      if (attachedFile) {
        await admin.from("b2_upload_sessions").delete().eq("id", session.id);
        continue;
      }
      if (session.completed_at) await deleteB2Object(client, config, session.object_key);
      else await abortB2MultipartUpload(client, config, session.object_key, session.upload_id);
      await admin.from("b2_upload_sessions").delete().eq("id", session.id);
    } catch {
      // Backblaze also aborts incomplete multipart sessions automatically after its lifecycle window.
    }
  }
}

Deno.serve(async (request) => {
  const context = await clientsFor(request);
  if (isResponse(context)) return context;

  let requestBody: Record<string, unknown>;
  try {
    requestBody = await request.json() as Record<string, unknown>;
  } catch {
    return errorResponse("A valid upload request is required.", 400);
  }
  if (getAction(requestBody) === "status") {
    try {
      const config = getB2Configuration();
      return json({ b2Configured: true, maxFileBytes: config.maxFileBytes, maxSubmissionBytes: config.maxSubmissionBytes });
    } catch {
      return json({ b2Configured: false, maxFileBytes: 50 * 1024 * 1024, maxSubmissionBytes: 200 * 1024 * 1024 });
    }
  }

  if (getAction(requestBody) === "set-platforms") {
    try {
      const body = requestBody;
      const fileId = String(body.fileId ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(fileId)) return errorResponse("Choose a valid distribution file.");
      const { data: file, error: fileError } = await context.admin.from("submission_files")
        .select("id,submission_id,file_kind").eq("id", fileId).eq("owner_id", context.user.id).maybeSingle();
      if (fileError || !file || file.file_kind !== "distribution") return errorResponse("Distribution file not found.", 404);
      const { data: submission, error: submissionError } = await context.admin.from("product_submissions")
        .select("id,status").eq("id", file.submission_id).eq("owner_id", context.user.id).maybeSingle();
      if (submissionError || !submission || !["draft", "uploading", "rejected"].includes(submission.status)) {
        return errorResponse("Only unpublished submission files can be updated.", 403);
      }
      const supportedSystems = parseSupportedSystems(body.supportedSystems, [...ALLOWED_SYSTEMS]);
      if (!supportedSystems) return errorResponse("Choose at least one declared operating system for this file.");
      const { error: updateError } = await context.admin.from("submission_files").update({ supported_systems: supportedSystems })
        .eq("id", fileId).eq("owner_id", context.user.id);
      if (updateError) return errorResponse("The file's platform information could not be saved.", 503);
      return json({ fileId, supportedSystems });
    } catch {
      return errorResponse("The file's platform information could not be saved.", 503);
    }
  }

  let config;
  try {
    config = getB2Configuration();
  } catch (error) {
    const message = error instanceof Error ? error.message : "B2 is not configured on the server.";
    return errorResponse(message, 503, "B2_NOT_CONFIGURED");
  }

  const client = createB2Client(config);
  try {
    const body = requestBody;
    const action = getAction(body);
    await cleanupExpired(context.admin, client, config);

    if (action === "list") {
      const submissionId = String(body.submissionId ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(submissionId)) return errorResponse("Choose a valid submission.");
      const { data: submission } = await context.admin.from("product_submissions").select("id,status")
        .eq("id", submissionId).eq("owner_id", context.user.id).maybeSingle();
      if (!submission) return errorResponse("Submission not found.", 404);
      if (!["draft", "uploading", "rejected", "approved"].includes(submission.status)) return json({ uploads: [] });
      const { data, error } = await context.admin.from("b2_upload_sessions")
        .select("id,original_filename,expected_size,part_size,last_modified_ms,expires_at,completed_at,supported_systems,file_kind")
        .eq("submission_id", submissionId).eq("owner_id", context.user.id)
        .gt("expires_at", new Date().toISOString()).order("created_at", { ascending: true });
      if (error) return errorResponse("Resumable uploads could not be loaded.", 503);
      return json({ uploads: data ?? [] });
    }

    if (action === "create") {
      const submissionId = String(body.submissionId ?? "");
      const filename = String(body.filename ?? "");
      if (body.fileKind !== undefined && body.fileKind !== "distribution" && body.fileKind !== "patch") return errorResponse("Choose a supported upload type.");
      const fileKind = body.fileKind === "patch" ? "patch" : "distribution";
      const expectedSize = Number(body.size);
      const lastModifiedMs = Number(body.lastModifiedMs);
      if (!/^[0-9a-f-]{36}$/i.test(submissionId) || !safeOriginalFilename(filename)) return errorResponse("Invalid submission or filename.");
      if (!Number.isSafeInteger(expectedSize) || expectedSize <= 0 || expectedSize > config.maxFileBytes) {
        return errorResponse(`Files must be between 1 byte and ${config.maxFileBytes} bytes.`, 413, "B2_FILE_SIZE_LIMIT");
      }
      if (!Number.isSafeInteger(lastModifiedMs) || lastModifiedMs < 0) return errorResponse("The file selection could not be verified.");
      const { data: submission, error: submissionError } = await context.admin.from("product_submissions")
        .select("id,owner_id,status,operating_systems,unscanned_upload_confirmed_at").eq("id", submissionId).eq("owner_id", context.user.id).maybeSingle();
      if (submissionError || !submission || !(await acceptsUploadForSubmission(context.admin, submissionId, context.user.id, fileKind))) {
        return errorResponse("This product cannot accept this release upload.", 403);
      }
      if (fileKind === "patch" && !/\.(pwr|sig)$/i.test(filename)) return errorResponse("Butler patch uploads must be a .pwr patch or its .sig signature file.");
      if (fileKind === "distribution" && !submission.operating_systems?.length) return errorResponse("The product has no supported operating systems set.");
      const supportedSystems = fileKind === "patch" ? [] : parseSupportedSystems(body.supportedSystems, [...ALLOWED_SYSTEMS]);
      if (fileKind === "distribution" && !supportedSystems) return errorResponse("Choose at least one supported operating system for this file from the product's declared platforms.");

      if (submission.status !== "approved") {
        const { data: registeredFile, error: registeredFileError } = await context.admin.from("submission_files")
          .select("id,byte_size,storage_provider,supported_systems").eq("submission_id", submissionId).eq("owner_id", context.user.id)
          .eq("original_filename", filename).eq("file_kind", fileKind).maybeSingle();
        if (registeredFileError) return errorResponse("An existing uploaded file could not be checked.", 503);
        if (registeredFile) {
          if (registeredFile.storage_provider !== "b2" || Number(registeredFile.byte_size) !== expectedSize) {
            return errorResponse("A file with this name is already attached to this submission.", 409);
          }
          return json({ alreadyUploaded: true, file: { id: registeredFile.id }, supportedSystems: registeredFile.supported_systems ?? [] });
        }
      }

      const { data: existing, error: existingError } = await context.admin.from("b2_upload_sessions").select("*")
        .eq("submission_id", submissionId).eq("owner_id", context.user.id).eq("original_filename", filename)
        .eq("file_kind", fileKind).eq("expected_size", expectedSize).eq("last_modified_ms", lastModifiedMs)
        .gt("expires_at", new Date().toISOString()).maybeSingle();
      if (existingError) return errorResponse("An existing upload session could not be resumed.", 503);
      if (existing) {
        const session = existing as UploadSession;
        if (fileKind === "distribution" && !session.supported_systems?.length) {
          const { error: platformError } = await context.admin.from("b2_upload_sessions").update({ supported_systems: supportedSystems })
            .eq("id", session.id).eq("owner_id", context.user.id);
          if (platformError) return errorResponse("The file's platform information could not be saved.", 503);
          session.supported_systems = supportedSystems;
        }
        const totalParts = Math.ceil(expectedSize / session.part_size);
        if (session.completed_at) return json({ sessionId: session.id, partSize: session.part_size, totalParts, uploadedParts: [], completedObject: true, resumed: true, supportedSystems: session.supported_systems ?? [] });
        const parts = await listAllB2Parts(client, config, session.object_key, session.upload_id);
        return json({ sessionId: session.id, partSize: session.part_size, totalParts, uploadedParts: parts.map((part) => part.PartNumber), completedObject: false, resumed: true, supportedSystems: session.supported_systems ?? [] });
      }

      const sessionId = crypto.randomUUID();
      const objectKey = `publishers/${context.user.id}/${submissionId}/${crypto.randomUUID()}`;
      const partSize = calculateB2PartSize(expectedSize, config.partBytes);
      const uploadId = await createB2MultipartUpload(client, config, {
        objectKey, filename, size: expectedSize, ownerId: context.user.id, submissionId, sessionId, fileKind,
      });
      const { error: reserveError } = await context.admin.rpc("reserve_b2_upload_session", {
        _id: sessionId,
        _submission_id: submissionId,
        _owner_id: context.user.id,
        _object_key: objectKey,
        _upload_id: uploadId,
        _original_filename: filename,
        _expected_size: expectedSize,
        _part_size: partSize,
        _last_modified_ms: lastModifiedMs,
        _max_file_bytes: config.maxFileBytes,
        _max_submission_bytes: config.maxSubmissionBytes,
        _expires_at: new Date(Date.now() + config.sessionHours * 60 * 60 * 1000).toISOString(),
        _file_kind: fileKind,
      });
      if (reserveError) {
        await abortB2MultipartUpload(client, config, objectKey, uploadId);
        return errorResponse(reserveError.message.includes("combined upload limit")
          ? `The submission exceeds its combined ${config.maxSubmissionBytes} byte upload limit.`
          : "The upload could not be reserved for this submission.", 409, "B2_UPLOAD_RESERVATION_FAILED");
      }
      const { error: platformError } = await context.admin.from("b2_upload_sessions").update({ supported_systems: supportedSystems ?? [] })
        .eq("id", sessionId).eq("owner_id", context.user.id);
      if (platformError) {
        await abortB2MultipartUpload(client, config, objectKey, uploadId);
        await context.admin.from("b2_upload_sessions").delete().eq("id", sessionId).eq("owner_id", context.user.id);
        return errorResponse("The file's platform information could not be saved.", 503);
      }
      return json({ sessionId, partSize, totalParts: Math.ceil(expectedSize / partSize), uploadedParts: [], completedObject: false, resumed: false, supportedSystems: supportedSystems ?? [] });
    }

    if (action === "sign-parts") {
      const session = await loadOwnedSession(context.admin, body.sessionId, context.user.id);
      if (!session || session.expires_at <= new Date().toISOString() || session.completed_at) return errorResponse("The upload session is unavailable or expired.", 404);
      if (!(await acceptsUploadForSubmission(context.admin, session.submission_id, context.user.id, session.file_kind))) return errorResponse("This submission no longer accepts uploads.", 403);
      const partNumbers = Array.isArray(body.partNumbers) ? body.partNumbers.map(Number) : [];
      const totalParts = Math.ceil(Number(session.expected_size) / Number(session.part_size));
      if (!partNumbers.length || partNumbers.length > 20 || partNumbers.some((part) => !Number.isInteger(part) || part < 1 || part > totalParts)) {
        return errorResponse("Choose valid upload parts.");
      }
      const uploaded = new Set((await listAllB2Parts(client, config, session.object_key, session.upload_id)).map((part) => part.PartNumber));
      if (partNumbers.some((part) => uploaded.has(part))) return errorResponse("Some requested parts have already uploaded. Refresh the upload status before retrying.", 409);
      const urls = await signB2Parts(client, config, session.object_key, session.upload_id, partNumbers);
      return json({ parts: urls });
    }

    if (action === "complete") {
      const session = await loadOwnedSession(context.admin, body.sessionId, context.user.id);
      if (!session || session.expires_at <= new Date().toISOString()) return errorResponse("The upload session is unavailable or expired.", 404);
      if (!(await acceptsUploadForSubmission(context.admin, session.submission_id, context.user.id, session.file_kind))) return errorResponse("This submission cannot accept files.", 403);
      const { data: existingFile, error: existingFileError } = await context.admin.from("submission_files").select("id,original_filename,byte_size,content_type,sha256,safety_status,malware_scan_status,supported_systems")
        .eq("storage_provider", "b2").eq("storage_path", session.object_key)
        .eq("owner_id", context.user.id).eq("submission_id", session.submission_id).maybeSingle();
      if (existingFileError) return errorResponse("The uploaded file record could not be checked.", 503);
      if (existingFile) {
        await context.admin.from("b2_upload_sessions").delete().eq("id", session.id);
        return json({ file: existingFile });
      }

      if (!session.completed_at) {
        try {
          const parts = await listAllB2Parts(client, config, session.object_key, session.upload_id);
          const expectedParts = Math.ceil(Number(session.expected_size) / Number(session.part_size));
          if (parts.length !== expectedParts || parts.some((part, index) => {
            const expectedNumber = index + 1;
            const expectedBytes = expectedNumber === expectedParts
              ? Number(session.expected_size) - Number(session.part_size) * (expectedParts - 1)
              : Number(session.part_size);
            return part.PartNumber !== expectedNumber || part.Size !== expectedBytes;
          })) return errorResponse("One or more upload parts are missing or have an unexpected size.", 409, "B2_PARTS_INCOMPLETE");
          await completeB2MultipartUpload(client, config, session.object_key, session.upload_id,
            parts.map(({ PartNumber, ETag }) => ({ PartNumber, ETag })));
        } catch (error) {
          if (!isMissingUpload(error)) throw error;
          // The object may have completed just before a transient function failure.
          // Metadata and total size are checked again below before registration.
        }
      }

      let verified: { byteSize: number; contentType: string; etag: string };
      try {
        verified = await validateB2Object(client, config, {
          key: session.object_key,
          ownerId: session.owner_id,
          submissionId: session.submission_id,
          sessionId: session.id,
          filename: session.original_filename,
          expectedSize: Number(session.expected_size),
          fileKind: session.file_kind,
        });
      } catch (error) {
        await deleteB2Object(client, config, session.object_key);
        await context.admin.from("b2_upload_sessions").delete().eq("id", session.id);
        throw error;
      }
      const { error: markCompleteError } = await context.admin.from("b2_upload_sessions").update({ completed_at: new Date().toISOString() }).eq("id", session.id);
      if (markCompleteError) return errorResponse("The completed upload could not be recorded. Retry completion.", 503);
      const { data: file, error: insertError } = await context.admin.from("submission_files").insert({
        submission_id: session.submission_id,
        owner_id: session.owner_id,
        file_kind: session.file_kind,
        original_filename: session.original_filename,
        storage_path: session.object_key,
        storage_provider: "b2",
        storage_etag: verified.etag,
        byte_size: verified.byteSize,
        content_type: verified.contentType,
        sha256: null,
        safety_status: "unverified",
        malware_scan_status: "not_configured",
        supported_systems: session.file_kind === "distribution" ? session.supported_systems ?? [] : [],
      }).select("id,original_filename,byte_size,content_type,sha256,safety_status,malware_scan_status,supported_systems").single();
      if (insertError) return errorResponse("The upload is verified but could not be attached to the submission. Retry completion.", 409);
      await context.admin.from("b2_upload_sessions").delete().eq("id", session.id);
      return json({ file });
    }

    if (action === "abort") {
      const session = await loadOwnedSession(context.admin, body.sessionId, context.user.id);
      if (!session) return json({ ok: true });
      if (!(await acceptsUploadForSubmission(context.admin, session.submission_id, context.user.id, session.file_kind))) return errorResponse("This upload can no longer be discarded.", 403);
      const { data: file } = await context.admin.from("submission_files").select("id,owner_id,submission_id")
        .eq("storage_provider", "b2").eq("storage_path", session.object_key).maybeSingle();
      if (file) {
        if (file.owner_id !== context.user.id || file.submission_id !== session.submission_id) return errorResponse("File ownership could not be verified.", 403);
        const { data: releaseFile } = await context.admin.from("product_release_files").select("file_id").eq("file_id", file.id).maybeSingle();
        const { data: patchFile } = await context.admin.from("product_release_patches").select("id")
          .or(`patch_file_id.eq.${file.id},signature_file_id.eq.${file.id}`).maybeSingle();
        if (releaseFile || patchFile) return errorResponse("A published release file cannot be discarded.", 409);
        await deleteB2Object(client, config, session.object_key);
        const { error: deleteFileError } = await context.admin.from("submission_files").delete().eq("id", file.id).eq("owner_id", context.user.id);
        if (deleteFileError) return errorResponse("The object was removed but its submission record could not be deleted.", 503);
      } else if (session.completed_at) await deleteB2Object(client, config, session.object_key);
      else await abortB2MultipartUpload(client, config, session.object_key, session.upload_id);
      const { error: deleteSessionError } = await context.admin.from("b2_upload_sessions").delete().eq("id", session.id);
      if (deleteSessionError) return errorResponse("The upload was stopped but its session record could not be cleared.", 503);
      return json({ ok: true });
    }

    if (action === "delete-file") {
      const fileId = String(body.fileId ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(fileId)) return errorResponse("Choose a valid file.");
      const { data: file, error: fileError } = await context.admin.from("submission_files")
        .select("id,submission_id,owner_id,storage_path,storage_provider,file_kind").eq("id", fileId).eq("owner_id", context.user.id).maybeSingle();
      if (fileError || !file || file.storage_provider !== "b2") return errorResponse("File not found.", 404);
      const { data: submission } = await context.admin.from("product_submissions").select("status")
        .eq("id", file.submission_id).eq("owner_id", context.user.id).maybeSingle();
      if (!submission) return errorResponse("File ownership could not be verified.", 403);
      if (submission.status === "approved") {
        const { data: product } = await context.admin.from("products").select("id")
          .eq("submission_id", file.submission_id).eq("owner_id", context.user.id).eq("status", "active").maybeSingle();
        const { data: releaseFile } = await context.admin.from("product_release_files").select("file_id").eq("file_id", file.id).maybeSingle();
        const { data: patchFile } = await context.admin.from("product_release_patches").select("id")
          .or(`patch_file_id.eq.${file.id},signature_file_id.eq.${file.id}`).maybeSingle();
        if (!product || releaseFile || patchFile) return errorResponse("Files already attached to a published release cannot be removed.", 403);
      } else if (!["draft", "uploading", "rejected"].includes(submission.status)) {
        return errorResponse("This submission cannot remove files.", 403);
      }
      if (!isOwnedB2ObjectKey(file.storage_path, context.user.id, file.submission_id)) return errorResponse("File ownership could not be verified.", 403);
      await deleteB2Object(client, config, file.storage_path);
      const { error: deleteError } = await context.admin.from("submission_files").delete().eq("id", file.id).eq("owner_id", context.user.id);
      if (deleteError) return errorResponse("The object was removed but its metadata could not be deleted.", 503);
      return json({ ok: true });
    }

    return errorResponse("Choose a supported upload action.", 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : "The B2 upload request could not be completed.";
    return errorResponse(message, 400);
  }
});
