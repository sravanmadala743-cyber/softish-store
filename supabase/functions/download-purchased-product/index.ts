import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { clientsFor, isResponse, json } from "../_shared/http.ts";
import { canGrantDownload } from "../_shared/payment-core.mjs";
import { createB2Client, getB2Configuration, signB2Download, validateB2Object } from "../_shared/b2.ts";

type ReleaseRow = { id: string; channel: string; version: string; release_notes: string; published_at: string };

async function listedFile(admin: SupabaseClient, id: string) {
  const { data } = await admin.from("submission_files")
    .select("id,owner_id,file_kind,content_type,original_filename,byte_size,supported_systems,malware_scan_status,safety_status")
    .eq("id", id).maybeSingle();
  return data;
}

function publicFile(file: NonNullable<Awaited<ReturnType<typeof listedFile>>>, product: { operating_systems?: string[] }) {
  return {
    id: file.id,
    filename: file.original_filename,
    bytes: file.byte_size,
    contentType: file.content_type,
    supportedSystems: file.supported_systems?.length ? file.supported_systems : product.operating_systems ?? [],
  };
}

Deno.serve(async (request) => {
  const context = await clientsFor(request);
  if (isResponse(context)) return context;
  try {
    const body = await request.json();
    const productId = body.productId;
    const fileId = body.fileId;
    const action = body.action;
    const requestedReleaseId = body.releaseId;
    const downloadKind = body.downloadKind === "patch" || body.downloadKind === "signature" ? body.downloadKind : "build";
    if (typeof productId !== "string" || !/^[0-9a-f-]{36}$/i.test(productId)) return json({ error: "Choose a valid product." }, 400);
    if (action !== "list" && action !== "download") return json({ error: "Choose a download action." }, 400);
    if (action === "download" && (typeof fileId !== "string" || !/^[0-9a-f-]{36}$/i.test(fileId))) {
      return json({ error: "Choose a valid download file." }, 400);
    }

    const { data: product, error: productError } = await context.admin.from("products")
      .select("id,name,status,submission_id,owner_id,pricing_status,operating_systems").eq("id", productId).maybeSingle();
    if (productError || !product || product.status !== "active") return json({ error: "This product is not available." }, 404);

    let hasEntitlement = false;
    if (product.pricing_status !== "free") {
      const { data: entitlement, error: entitlementError } = await context.admin.from("purchase_entitlements")
        .select("id").eq("product_id", productId).eq("buyer_id", context.user.id).is("revoked_at", null).maybeSingle();
      if (entitlementError || !entitlement) return json({ error: "A verified purchase is required before downloading this product." }, 403);
      hasEntitlement = true;
    }

    if (action === "list") {
      if (product.pricing_status !== "free" && !hasEntitlement) return json({ error: "A verified purchase is required before viewing downloads." }, 403);
      const { data: allReleases, error: releaseError } = await context.admin.from("product_releases")
        .select("id,channel,version,release_notes,published_at").eq("product_id", productId)
        .order("published_at", { ascending: false });
      if (releaseError) return json({ error: "Release channels could not be checked." }, 503);
      const latestByChannel = new Map<string, ReleaseRow>();
      for (const release of (allReleases ?? []) as ReleaseRow[]) if (!latestByChannel.has(release.channel)) latestByChannel.set(release.channel, release);
      const channels = [];
      for (const release of latestByChannel.values()) {
        const { data: fileLinks, error: linksError } = await context.admin.from("product_release_files")
          .select("file_id").eq("release_id", release.id);
        if (linksError) return json({ error: "Release packages could not be checked." }, 503);
        const files = await Promise.all((fileLinks ?? []).map((row) => listedFile(context.admin, row.file_id)));
        const validFiles = files.filter((file) => file?.file_kind === "distribution" && file.owner_id === product.owner_id
          && canGrantDownload({ productStatus: product.status, pricingStatus: product.pricing_status, entitlement: hasEntitlement,
            malwareScanStatus: file.malware_scan_status, safetyStatus: file.safety_status }));
        const { data: patchRows, error: patchError } = await context.admin.from("product_release_patches")
          .select("id,from_release_id,to_release_id,patch_file_id,signature_file_id")
          .eq("to_release_id", release.id);
        if (patchError) return json({ error: "Incremental updates could not be checked." }, 503);
        const patchEntries = [];
        for (const patch of patchRows ?? []) {
          const [{ data: fromRelease }, patchFile, signatureFile] = await Promise.all([
            context.admin.from("product_releases").select("id,version,channel,product_id").eq("id", patch.from_release_id).maybeSingle(),
            listedFile(context.admin, patch.patch_file_id),
            listedFile(context.admin, patch.signature_file_id),
          ]);
          if (!fromRelease || fromRelease.product_id !== productId || fromRelease.channel !== release.channel
            || !patchFile || patchFile.file_kind !== "patch" || patchFile.owner_id !== product.owner_id
            || !signatureFile || signatureFile.file_kind !== "patch" || signatureFile.owner_id !== product.owner_id) continue;
          if (![patchFile, signatureFile].every((file) => canGrantDownload({ productStatus: product.status,
            pricingStatus: product.pricing_status, entitlement: hasEntitlement, malwareScanStatus: file.malware_scan_status,
            safetyStatus: file.safety_status }))) continue;
          patchEntries.push({
            fromVersion: fromRelease.version,
            toVersion: release.version,
            releaseId: release.id,
            patchFile: publicFile(patchFile, product),
            signatureFile: publicFile(signatureFile, product),
          });
        }
        channels.push({
          name: release.channel, releaseId: release.id, version: release.version,
          releaseNotes: release.release_notes, publishedAt: release.published_at,
          files: validFiles.map((file) => publicFile(file, product)), patches: patchEntries,
        });
      }
      channels.sort((a, b) => a.name === "stable" ? -1 : b.name === "stable" ? 1 : a.name.localeCompare(b.name));
      if (!channels.length) {
        const { data: legacyFiles, error: filesError } = await context.admin.from("submission_files")
          .select("id,owner_id,content_type,original_filename,byte_size,supported_systems,malware_scan_status,safety_status")
          .eq("submission_id", product.submission_id).eq("file_kind", "distribution").order("created_at", { ascending: true });
        if (filesError) return json({ error: "Available download files could not be checked." }, 503);
        const files = legacyFiles ?? [];
        if (files.some((file) => file.owner_id !== product.owner_id || !canGrantDownload({ productStatus: product.status,
          pricingStatus: product.pricing_status, entitlement: hasEntitlement, malwareScanStatus: file.malware_scan_status,
          safetyStatus: file.safety_status }))) return json({ error: "Download access is not authorized." }, 403);
        channels.push({ name: "stable", releaseId: null, version: product.version, releaseNotes: "", publishedAt: null,
          files: files.map((file) => ({ id: file.id, filename: file.original_filename, bytes: file.byte_size,
            contentType: file.content_type, supportedSystems: file.supported_systems?.length ? file.supported_systems : product.operating_systems ?? [] })), patches: [] });
      }
      return json({
        productName: product.name,
        channels,
        files: channels.find((item) => item.name === "stable")?.files ?? channels[0]?.files ?? [],
      });
    }

    let fileKind: "distribution" | "patch" = downloadKind === "build" ? "distribution" : "patch";
    if (requestedReleaseId !== undefined && (typeof requestedReleaseId !== "string" || !/^[0-9a-f-]{36}$/i.test(requestedReleaseId))) {
      return json({ error: "Choose a valid release." }, 400);
    }
    if (typeof requestedReleaseId === "string") {
      const { data: release } = await context.admin.from("product_releases").select("id,product_id,submission_id,owner_id")
        .eq("id", requestedReleaseId).eq("product_id", productId).maybeSingle();
      if (!release || release.submission_id !== product.submission_id || release.owner_id !== product.owner_id) return json({ error: "This release is not available." }, 404);
      if (downloadKind === "build") {
        const { data: link } = await context.admin.from("product_release_files").select("file_id")
          .eq("release_id", release.id).eq("file_id", fileId).maybeSingle();
        if (!link) return json({ error: "This package is not part of the selected release." }, 403);
      } else {
        const column = downloadKind === "patch" ? "patch_file_id" : "signature_file_id";
        const { data: patchLink } = await context.admin.from("product_release_patches").select("id")
          .eq("to_release_id", release.id).eq(column, fileId).maybeSingle();
        if (!patchLink) return json({ error: "This update file is not part of the selected release." }, 403);
      }
    } else if (downloadKind !== "build") {
      return json({ error: "Choose the release for this update file." }, 400);
    }
    const { data: file, error: fileError } = await context.admin.from("submission_files")
      .select("id,owner_id,storage_provider,storage_path,storage_etag,sha256,content_type,original_filename,byte_size,supported_systems,malware_scan_status,safety_status,file_kind")
      .eq("id", fileId).eq("submission_id", product.submission_id).eq("file_kind", fileKind).maybeSingle();
    if (fileError || !file) return json({ error: "This download file is not available." }, 404);
    if (file.owner_id !== product.owner_id || !canGrantDownload({
      productStatus: product.status,
      pricingStatus: product.pricing_status,
      entitlement: hasEntitlement,
      malwareScanStatus: file.malware_scan_status,
      safetyStatus: file.safety_status,
    })) return json({ error: "Download access is not authorized." }, 403);

    let url: string;
    if (file.storage_provider === "b2") {
      const b2Config = getB2Configuration();
      const b2Client = createB2Client(b2Config);
      if (!file.storage_etag || file.sha256 !== null) return json({ error: "The B2 file verification metadata is incomplete." }, 503);
      const verified = await validateB2Object(b2Client, b2Config, {
        key: file.storage_path,
        ownerId: product.owner_id,
        submissionId: product.submission_id,
        filename: file.original_filename,
        expectedSize: Number(file.byte_size),
        expectedEtag: file.storage_etag,
          fileKind,
      });
      if (verified.byteSize !== Number(file.byte_size) || verified.contentType !== file.content_type) {
        return json({ error: "The file no longer matches its verified listing metadata." }, 403);
      }
      url = await signB2Download(b2Client, b2Config, file.storage_path, file.original_filename);
    } else if (file.storage_provider === "supabase") {
      const { data, error } = await context.admin.storage.from("submission-quarantine")
        .createSignedUrl(file.storage_path, 60, { download: file.original_filename });
      if (error || !data?.signedUrl) return json({ error: "A temporary download link could not be issued." }, 503);
      url = data.signedUrl;
    } else {
      return json({ error: "This product uses an unsupported storage provider." }, 503);
    }

    await context.admin.from("payment_audit_logs").insert({
      actor_id: context.user.id,
      action: "authorized_product_download",
      details: { product_id: productId, file_id: file.id, storage_provider: file.storage_provider },
    });
    return json({
      file: {
        id: file.id,
        filename: file.original_filename,
        bytes: file.byte_size,
        supportedSystems: file.supported_systems?.length ? file.supported_systems : product.operating_systems ?? [],
        url,
        expiresInSeconds: 60,
      },
    });
  } catch {
    return json({ error: "Download authorization failed." }, 400);
  }
});
