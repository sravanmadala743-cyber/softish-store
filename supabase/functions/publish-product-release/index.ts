import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { clientsFor, isResponse, json } from "../_shared/http.ts";

function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value);
}

Deno.serve(async (request) => {
  const context = await clientsFor(request);
  if (isResponse(context)) return context;
  try {
    const body = await request.json();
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
      .select("id,owner_id,submission_id,file_kind").in("id", fileIds);
    if (filesError || files?.length !== fileIds.length || files.some((file) => file.owner_id !== context.user.id
      || file.submission_id !== product.submission_id || file.file_kind !== "distribution")) {
      return json({ error: "Every full release file must be uploaded to this product by your account." }, 403);
    }
    if (hasPatch) {
      const patchIds = [patchFileId, signatureFileId];
      const { data: patchFiles, error: patchError } = await context.admin.from("submission_files")
        .select("id,owner_id,submission_id,file_kind,original_filename").in("id", patchIds);
      if (patchError || patchFiles?.length !== 2 || patchFiles.some((file) => file.owner_id !== context.user.id
        || file.submission_id !== product.submission_id || file.file_kind !== "patch")
        || !patchFiles.some((file) => file.id === patchFileId && file.original_filename.toLowerCase().endsWith(".pwr"))
        || !patchFiles.some((file) => file.id === signatureFileId && file.original_filename.toLowerCase().endsWith(".sig"))) {
        return json({ error: "The Butler patch and signature must both be uploaded for this product." }, 403);
      }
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
