import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { clientsFor, isResponse, json } from "../_shared/http.ts";

function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value);
}

type ReleaseScanFile = {
  id: string;
  owner_id: string;
  submission_id: string;
  file_kind: string;
  original_filename?: string;
  malware_scan_status: string;
  safety_status: string;
  scan_sha256: string | null;
  scan_engine_count: number | null;
  scan_detected_count: number | null;
  scan_engine_version: string | null;
  scan_started_at: string | null;
  scan_completed_at: string | null;
};

Deno.serve(async (request) => {
  const context = await clientsFor(request);
  if (isResponse(context)) return context;
  try {
    const body = await request.json();
    if (body.action === "retry-scan-job") {
      const jobId = body.jobId;
      if (!isUuid(jobId)) return json({ error: "Choose a valid queued release." }, 400);
      const { data: job, error: jobError } = await context.admin.from("product_release_scan_jobs")
        .select("id,status,owner_id,channel,version").eq("id", jobId).eq("owner_id", context.user.id).maybeSingle();
      if (jobError || !job) return json({ error: "The queued release could not be found." }, 404);
      if (job.status === "rejected") return json({ error: "This release was stopped after a file was flagged. Remove that file and submit a new version." }, 409);
      if (job.status === "error") {
        const { error } = await context.admin.from("product_release_scan_jobs")
          .update({ status: "pending_scan", rejection_reason: null, updated_at: new Date().toISOString() })
          .eq("id", job.id).eq("owner_id", context.user.id).eq("status", "error");
        if (error) return json({ error: "The release could not be returned to the scan queue." }, 503);
      }
      const { data: releaseId, error } = await context.admin.rpc("finalize_product_release_scan_job", { _job_id: job.id });
      if (error) return json({ error: "The release is still waiting for a clean scan." }, 503);
      return releaseId
        ? json({ status: "published", releaseId, channel: job.channel, version: job.version })
        : json({ status: "pending_scan", channel: job.channel, version: job.version });
    }
    const productId = body.productId;
    const channel = typeof body.channel === "string" ? body.channel.trim().toLowerCase() : "";
    const version = typeof body.version === "string" ? body.version.trim() : "";
    const releaseNotes = typeof body.releaseNotes === "string" ? body.releaseNotes : "";
    const fileIds = Array.isArray(body.fileIds) ? body.fileIds : [];
    const fromReleaseId = body.fromReleaseId ?? null;
    const patchFileId = body.patchFileId ?? null;
    const signatureFileId = body.signatureFileId ?? null;
    if (!isUuid(productId)) return json({ error: "Choose a valid product." }, 400);
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(channel) || channel.length > 32) return json({ error: "Use a channel name with lowercase letters, numbers, and dashes." }, 400);
    if (!version || version.length > 80 || releaseNotes.length > 12000) return json({ error: "Enter a version and keep release notes under 12,000 characters." }, 400);
    if (fileIds.length < 1 || fileIds.length > 64 || fileIds.some((id: unknown) => !isUuid(id))) return json({ error: "Choose between one and 64 full release files." }, 400);
    if (new Set(fileIds).size !== fileIds.length) return json({ error: "The release file list contains duplicates." }, 400);
    const hasPatch = patchFileId !== null || signatureFileId !== null || fromReleaseId !== null;
    if (hasPatch && (!isUuid(fromReleaseId) || !isUuid(patchFileId) || !isUuid(signatureFileId))) {
      return json({ error: "A Butler update needs a previous release, a .pwr patch, and its .sig signature file." }, 400);
    }

    const { data: product, error: productError } = await context.admin.from("products")
      .select("id,submission_id,owner_id,status,pricing_status").eq("id", productId).eq("owner_id", context.user.id).maybeSingle();
    if (productError || !product || product.status !== "active" || product.pricing_status !== "free") {
      return json({ error: "Release channels currently require an active free Softish-hosted product. Gumroad sellers manage customer releases on Gumroad." }, 404);
    }
    const { data: files, error: filesError } = await context.admin.from("submission_files")
      .select("id,owner_id,submission_id,file_kind,malware_scan_status,safety_status,scan_sha256,scan_engine_count,scan_detected_count,scan_engine_version,scan_started_at,scan_completed_at").in("id", fileIds);
    const distributionFiles = (files ?? []) as ReleaseScanFile[];
    if (filesError || distributionFiles.length !== fileIds.length || distributionFiles.some((file) => file.owner_id !== context.user.id
      || file.submission_id !== product.submission_id || file.file_kind !== "distribution")) {
      return json({ error: "Every full release file must be uploaded to this product by your account." }, 403);
    }
    const isCleanScan = (file: ReleaseScanFile) => file.malware_scan_status === "clean" && file.safety_status === "scanned"
      && /^[0-9a-f]{64}$/.test(file.scan_sha256 ?? "") && file.scan_engine_count === 1
      && file.scan_detected_count === 0 && Boolean(file.scan_engine_version) && Boolean(file.scan_started_at) && Boolean(file.scan_completed_at);
    const isQueuedScan = (file: ReleaseScanFile) => file.malware_scan_status === "pending" && file.safety_status === "quarantined";
    if (distributionFiles.some((file) => !isCleanScan(file) && !isQueuedScan(file))) {
      return json({ error: "A release file is flagged or needs a scan retry. Keep it private and retry screening before publishing." }, 409);
    }
    let patchFiles: ReleaseScanFile[] = [];
    if (hasPatch) {
      const patchIds = [patchFileId, signatureFileId];
      const { data, error: patchError } = await context.admin.from("submission_files")
        .select("id,owner_id,submission_id,file_kind,original_filename,malware_scan_status,safety_status,scan_sha256,scan_engine_count,scan_detected_count,scan_engine_version,scan_started_at,scan_completed_at").in("id", patchIds);
      patchFiles = (data ?? []) as ReleaseScanFile[];
      if (patchError || patchFiles?.length !== 2 || patchFiles.some((file) => file.owner_id !== context.user.id
        || file.submission_id !== product.submission_id || file.file_kind !== "patch")
        || patchFiles.some((file) => !isCleanScan(file) && !isQueuedScan(file))
        || !patchFiles.some((file) => file.id === patchFileId && file.original_filename?.toLowerCase().endsWith(".pwr"))
        || !patchFiles.some((file) => file.id === signatureFileId && file.original_filename?.toLowerCase().endsWith(".sig"))) {
        return json({ error: "The Butler patch and signature must both be uploaded for this product." }, 403);
      }
      const { data: sourceRelease } = await context.admin.from("product_releases").select("id")
        .eq("id", fromReleaseId).eq("product_id", product.id).eq("channel", channel).maybeSingle();
      if (!sourceRelease) return json({ error: "Choose an earlier release from the same channel as the Butler patch." }, 400);
    }

    const allFiles = [...distributionFiles, ...patchFiles];
    if (allFiles.some(isQueuedScan)) {
      const { data: queued, error: queueError } = await context.admin.from("product_release_scan_jobs").insert({
        product_id: product.id,
        submission_id: product.submission_id,
        owner_id: context.user.id,
        channel,
        version,
        release_notes: releaseNotes,
        file_ids: fileIds,
        from_release_id: fromReleaseId,
        patch_file_id: patchFileId,
        signature_file_id: signatureFileId,
        status: "pending_scan",
      }).select("id").single();
      if (queueError || !queued) {
        const { data: existing } = await context.admin.from("product_release_scan_jobs").select("id,status")
          .eq("product_id", product.id).eq("channel", channel).eq("version", version).eq("status", "pending_scan").maybeSingle();
        if (existing) return json({ status: "pending_scan", releaseRequestId: existing.id, channel, version });
        if (queueError?.message.includes("duplicate key")) return json({ error: "That version already exists on this channel. Choose a new version number." }, 409);
        return json({ error: "The release could not be queued for private screening." }, 400);
      }
      return json({ status: "pending_scan", releaseRequestId: queued.id, channel, version });
    }

    const { data: releaseId, error: publishError } = await context.admin.rpc("publish_product_release", {
      _owner_id: context.user.id,
      _product_id: product.id,
      _channel: channel,
      _version: version,
      _release_notes: releaseNotes,
      _file_ids: fileIds,
      _from_release_id: fromReleaseId,
      _patch_file_id: patchFileId,
      _signature_file_id: signatureFileId,
    });
    if (publishError || !releaseId) {
      const message = publishError?.message ?? "The release could not be published.";
      if (message.includes("duplicate key") || message.includes("product_releases_product_id_channel_version_key")) {
        return json({ error: "That version already exists on this channel. Choose a new version number." }, 409);
      }
      return json({ error: "The release could not be published. Check the selected files and channel, then try again." }, 400);
    }
    return json({ releaseId, channel, version });
  } catch {
    return json({ error: "The release request could not be completed." }, 400);
  }
});
