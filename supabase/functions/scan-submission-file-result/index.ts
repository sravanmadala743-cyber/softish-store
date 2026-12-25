import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { json, type AdminClient } from "../_shared/http.ts";
import { publishVerifiedSubmission } from "../_shared/publish-verified-submission.ts";

function decodeHex(value: string) {
  if (!/^[0-9a-f]{64}$/i.test(value)) return null;
  const bytes = new Uint8Array(32);
  for (let index = 0; index < bytes.length; index += 1) bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  return bytes;
}

async function verifySignature(body: string, timestamp: string, signature: string, secret: string) {
  const bytes = decodeHex(signature);
  if (!bytes) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  return await crypto.subtle.verify("HMAC", key, bytes, new TextEncoder().encode(`${timestamp}.${body}`));
}

async function readLimitedBody(request: Request, maxBytes: number) {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

async function finalizeQueuedReleases(admin: AdminClient, submissionId: string) {
  const { data: jobs, error: jobsError } = await admin.from("product_release_scan_jobs")
    .select("id").eq("submission_id", submissionId).eq("status", "pending_scan");
  if (jobsError) throw new Error("Pending release jobs could not be checked.");
  for (const job of jobs ?? []) {
    const { error } = await admin.rpc("finalize_product_release_scan_job", { _job_id: job.id });
    if (error) throw new Error("A clean release could not be finalized.");
  }
}

async function rejectQueuedReleasesForFile(admin: AdminClient, submissionId: string, fileId: string, at: string) {
  const { data: jobs, error } = await admin.from("product_release_scan_jobs")
    .select("id,file_ids,patch_file_id,signature_file_id").eq("submission_id", submissionId).eq("status", "pending_scan");
  if (error) throw new Error("Pending release jobs could not be checked.");
  const reason = "A release file was flagged by private screening. The release remains unpublished.";
  for (const job of jobs ?? []) {
    const distributionIds = Array.isArray(job.file_ids) ? job.file_ids as string[] : [];
    if (distributionIds.includes(fileId) || job.patch_file_id === fileId || job.signature_file_id === fileId) {
      const { error: updateError } = await admin.from("product_release_scan_jobs")
        .update({ status: "rejected", rejection_reason: reason, updated_at: at }).eq("id", job.id).eq("status", "pending_scan");
      if (updateError) throw new Error("The flagged release could not be stopped.");
    }
  }
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS" } });
  if (request.method !== "POST") return json({ error: "Use POST for scan results." }, 405);
  try {
    const declaredLength = Number(request.headers.get("Content-Length"));
    if (Number.isFinite(declaredLength) && declaredLength > 16_384) return json({ error: "Scan result is too large." }, 413);
    const bodyText = await readLimitedBody(request, 16_384);
    if (bodyText === null) return json({ error: "Scan result is too large." }, 413);
    const timestamp = request.headers.get("X-Softish-Timestamp") ?? "";
    const signature = request.headers.get("X-Softish-Signature") ?? "";
    const secret = Deno.env.get("SCAN_CALLBACK_SECRET")?.trim() ?? "";
    const parsedTime = Number(timestamp);
    if (!secret || secret.length < 32 || !Number.isSafeInteger(parsedTime) || Math.abs(Date.now() / 1000 - parsedTime) > 300
      || !await verifySignature(bodyText, timestamp, signature, secret)) {
      return json({ error: "The scan result signature is invalid or expired." }, 401);
    }
    const result = JSON.parse(bodyText) as Record<string, unknown>;
    const fileId = String(result.fileId ?? "");
    const scanId = String(result.scanId ?? "");
    const verdict = String(result.verdict ?? "");
    const sha256 = String(result.sha256 ?? "");
    const engineVersion = String(result.engineVersion ?? "");
    const byteSize = Number(result.byteSize);
    const detectedCount = Number(result.detectedCount);
    if (!/^[0-9a-f-]{36}$/i.test(fileId) || !/^[0-9a-f-]{36}$/i.test(scanId)
      || !["clean", "infected"].includes(verdict) || !/^[0-9a-f]{64}$/.test(sha256)
      || !engineVersion.startsWith("ClamAV ") || engineVersion.length > 160
      || !Number.isSafeInteger(byteSize) || byteSize < 1 || !Number.isSafeInteger(detectedCount)
      || detectedCount !== (verdict === "clean" ? 0 : 1)) {
      return json({ error: "The signed scan result is incomplete." }, 400);
    }
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) return json({ error: "The result receiver is not configured." }, 503);
    const admin = createClient<any>(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: file, error: fileError } = await admin.from("submission_files")
      .select("id,submission_id,owner_id,byte_size,sha256,malware_scan_status,scan_request_id")
      .eq("id", fileId).maybeSingle();
    if (fileError || !file) return json({ error: "The private file record could not be found." }, 404);
    if (Number(file.byte_size) !== byteSize || (file.sha256 && file.sha256 !== sha256)) return json({ error: "The scanned bytes do not match the registered file." }, 409);
    if (file.malware_scan_status === verdict && file.scan_request_id === scanId) {
      if (verdict === "clean") {
        try { await finalizeQueuedReleases(admin, file.submission_id); }
        catch { return json({ error: "The scan was recorded, but release finalization needs a retry." }, 503); }
      }
      return json({ status: verdict });
    }
    if (file.malware_scan_status !== "pending" || file.scan_request_id !== scanId) return json({ error: "This scan request is no longer current." }, 409);

    const completedAt = new Date().toISOString();
    const { error: updateError } = await admin.from("submission_files").update({
      malware_scan_status: verdict,
      safety_status: verdict === "clean" ? "scanned" : "rejected",
      scan_sha256: sha256,
      scan_engine_count: 1,
      scan_detected_count: detectedCount,
      scan_engine_version: engineVersion,
      scan_completed_at: completedAt,
    }).eq("id", fileId).eq("scan_request_id", scanId).eq("malware_scan_status", "pending");
    if (updateError) return json({ error: "The scan result could not be recorded." }, 503);

    if (verdict === "infected") {
      const reason = "ClamAV flagged a submitted file. It remains private and the listing was not published.";
      try { await rejectQueuedReleasesForFile(admin, file.submission_id, fileId, completedAt); }
      catch { return json({ error: "The file was flagged, but its release queue needs attention." }, 503); }
      await admin.from("product_submissions").update({ status: "rejected", rejection_reason: reason, reviewed_at: completedAt }).eq("id", file.submission_id).eq("status", "pending_review");
      await admin.from("moderation_logs").insert({ submission_id: file.submission_id, product_id: null, admin_id: null, action: "auto_rejected", reason, details: { provider: "clamav", file_id: fileId, detected: true } });
      return json({ status: "infected" });
    }

    try { await finalizeQueuedReleases(admin, file.submission_id); }
    catch { return json({ error: "The scan was recorded, but release finalization needs a retry." }, 503); }

    const { data: distributionFiles, error: filesError } = await admin.from("submission_files")
      .select("id,malware_scan_status,safety_status,scan_engine_version,scan_engine_count,scan_detected_count,scan_completed_at")
      .eq("submission_id", file.submission_id).eq("file_kind", "distribution");
    if (filesError) return json({ error: "The completed scan could not be matched to its submission." }, 503);
    const allClean = (distributionFiles ?? []).length > 0 && (distributionFiles ?? []).every((entry) =>
      entry.malware_scan_status === "clean" && entry.safety_status === "scanned" && entry.scan_engine_count === 1
      && entry.scan_detected_count === 0 && Boolean(entry.scan_engine_version) && Boolean(entry.scan_completed_at));
    if (allClean) {
      try {
        const published = await publishVerifiedSubmission(admin, file.submission_id);
        return json({ status: published.status, productId: published.productId });
      } catch {
        return json({ status: "clean", publication: "pending" });
      }
    }
    return json({ status: "clean", publication: "scanning" });
  } catch {
    return json({ error: "The signed scan result could not be processed." }, 400);
  }
});
