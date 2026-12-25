import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { clamAvSettings } from "../_shared/clamav.ts";
import { json, type AdminClient } from "../_shared/http.ts";
import { createB2Client, getB2Configuration, signB2Download } from "../_shared/b2.ts";
import { isOwnedB2ObjectKey } from "../_shared/b2-object-validation.mjs";

function constantTimeEqual(left: string, right: string) {
  const a = new TextEncoder().encode(left);
  const b = new TextEncoder().encode(right);
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) difference |= a[index] ^ b[index];
  return difference === 0;
}

function encodeBase64Url(value: Uint8Array) {
  return btoa(String.fromCharCode(...value)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

async function createTicket(payload: Record<string, unknown>, secret: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const encoded = encodeBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(encoded));
  return `${encoded}.${encodeBase64Url(new Uint8Array(signature))}`;
}

function serviceClient(): AdminClient {
  const url = Deno.env.get("SUPABASE_URL")?.trim();
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim();
  if (!url || !serviceKey) throw new Error("The private scan worker is not configured.");
  return createClient<any>(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function pendingFiles(admin: AdminClient) {
  const { data: submissions, error: submissionError } = await admin.from("product_submissions")
    .select("id").not("private_scan_consent_at", "is", null)
    .in("status", ["pending_review", "approved"]).limit(500);
  if (submissionError) throw new Error("The private scan queue could not be read.");
  const submissionIds = (submissions ?? []).map((row) => row.id as string);
  if (!submissionIds.length) return [];
  const { data: files, error: fileError } = await admin.from("submission_files")
    .select("id,submission_id,owner_id,file_kind,storage_provider,storage_path,original_filename,byte_size,storage_etag,sha256,malware_scan_status,scan_started_at,created_at")
    .in("submission_id", submissionIds).in("file_kind", ["distribution", "patch"])
    .eq("malware_scan_status", "pending").order("created_at", { ascending: true }).limit(100);
  if (fileError) throw new Error("The private scan queue could not be read.");
  const retryBefore = Date.now() - 2 * 60 * 60 * 1000;
  return (files ?? []).filter((file) => !file.scan_started_at || Date.parse(file.scan_started_at) < retryBefore);
}

async function finishAsError(admin: AdminClient, fileId: string, scanId: string) {
  const { error } = await admin.from("submission_files").update({
    malware_scan_status: "error", safety_status: "quarantined", scan_completed_at: new Date().toISOString(),
    scan_engine_count: null, scan_detected_count: null, scan_engine_version: null, scan_sha256: null,
  }).eq("id", fileId).eq("scan_request_id", scanId).eq("malware_scan_status", "pending");
  if (error) throw new Error("The incomplete scan could not be recorded.");
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ error: "Use POST for private scan queue requests." }, 405);
  let settings: ReturnType<typeof clamAvSettings>;
  try { settings = clamAvSettings(); }
  catch { return json({ error: "The private scan queue is not configured." }, 503); }
  const authorization = request.headers.get("Authorization") ?? "";
  if (!authorization.startsWith("Bearer ") || !constantTimeEqual(authorization.slice(7), settings.workerSecret)) {
    return json({ error: "Worker authorization failed." }, 401);
  }

  let claimedFileId = "";
  let claimedScanId = "";
  try {
    const body = await request.json().catch(() => ({})) as { action?: string; fileId?: string; scanId?: string };
    const admin = serviceClient();
    if (body.action === "failed") {
      if (!/^[0-9a-f-]{36}$/i.test(body.fileId ?? "") || !/^[0-9a-f-]{36}$/i.test(body.scanId ?? "")) {
        return json({ error: "The scan failure reference is invalid." }, 400);
      }
      await finishAsError(admin, body.fileId!, body.scanId!);
      return json({ status: "recorded" });
    }

    const files = await pendingFiles(admin);
    if (!files.length) return json({ status: body.action === "peek" ? "empty" : "empty" });
    if (body.action === "peek") return json({ status: "available" });

    for (const file of files) {
      const scanId = crypto.randomUUID();
      const { data: claimed, error: claimError } = await admin.rpc("claim_submission_file_scan", {
        _file_id: file.id, _scan_request_id: scanId, _force_retry: false,
      });
      if (claimError) throw new Error("A private scan could not be claimed.");
      if (claimed !== true) continue;
      claimedFileId = file.id;
      claimedScanId = scanId;

      let downloadUrl: string;
      if (file.storage_provider === "b2") {
        const config = getB2Configuration();
        if (!isOwnedB2ObjectKey(file.storage_path, file.owner_id, file.submission_id)) throw new Error("B2 file ownership validation failed.");
        downloadUrl = await signB2Download(createB2Client(config), config, file.storage_path, file.original_filename, 3600);
      } else if (file.storage_provider === "supabase") {
        if (!file.storage_path.startsWith(`${file.owner_id}/${file.submission_id}/`)) throw new Error("Supabase file ownership validation failed.");
        const { data, error } = await admin.storage.from("submission-quarantine").createSignedUrl(file.storage_path, 3600);
        if (error || !data?.signedUrl) throw new Error("A temporary private scan URL could not be created.");
        downloadUrl = data.signedUrl;
      } else {
        throw new Error("The file storage provider is unsupported.");
      }

      const ticket = await createTicket({
        scanId,
        fileId: file.id,
        storageProvider: file.storage_provider,
        downloadUrl,
        expectedSize: Number(file.byte_size),
        expectedEtag: file.storage_etag,
        expectedSha256: file.sha256,
        expiresAt: Math.floor(Date.now() / 1000) + 3600,
      }, settings.ticketSecret);
      return json({ status: "scan", ticket, fileId: file.id, scanId });
    }
    return json({ status: "empty" });
  } catch {
    if (claimedFileId && claimedScanId) {
      try { await finishAsError(serviceClient(), claimedFileId, claimedScanId); } catch { /* keep the file quarantined; stale claims are reclaimed later */ }
    }
    return json({ error: "The private scan queue could not provide a file." }, 503);
  }
});
