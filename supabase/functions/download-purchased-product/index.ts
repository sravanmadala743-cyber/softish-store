import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { clientsFor, isResponse, json } from "../_shared/http.ts";
import { canGrantDownload } from "../_shared/payment-core.mjs";
import { createB2Client, getB2Configuration, signB2Download, validateB2Object } from "../_shared/b2.ts";

Deno.serve(async (request) => {
  const context = await clientsFor(request);
  if (isResponse(context)) return context;
  try {
    const { productId } = await request.json();
    if (typeof productId !== "string" || !/^[0-9a-f-]{36}$/i.test(productId)) return json({ error: "Choose a valid product." }, 400);
    const { data: product, error: productError } = await context.admin.from("products")
      .select("id,name,status,submission_id,owner_id,pricing_status").eq("id", productId).maybeSingle();
    if (productError || !product || product.status !== "active") return json({ error: "This product is not available." }, 404);
    let hasEntitlement = false;
    if (product.pricing_status !== "free") {
      const { data: entitlement, error: entitlementError } = await context.admin.from("purchase_entitlements")
        .select("id").eq("product_id", productId).eq("buyer_id", context.user.id).is("revoked_at", null).maybeSingle();
      if (entitlementError || !entitlement) return json({ error: "A verified purchase is required before downloading this product." }, 403);
      hasEntitlement = true;
    }
    const { data: files, error: filesError } = await context.admin.from("submission_files")
      .select("id,owner_id,storage_provider,storage_path,storage_etag,sha256,content_type,original_filename,byte_size,malware_scan_status,safety_status")
      .eq("submission_id", product.submission_id).eq("file_kind", "distribution");
    if (filesError || !files?.length) return json({ error: "No authorized download files are available." }, 404);
    if (files.some((file) => !canGrantDownload({
      productStatus: product.status,
      pricingStatus: product.pricing_status,
      entitlement: hasEntitlement,
      malwareScanStatus: file.malware_scan_status,
      safetyStatus: file.safety_status,
    }))) {
      return json({ error: "Download access is not authorized." }, 403);
    }
    const downloads = [];
    const b2Files = files.filter((file) => file.storage_provider === "b2");
    const b2Config = b2Files.length ? getB2Configuration() : null;
    const b2Client = b2Config ? createB2Client(b2Config) : null;
    for (const file of files) {
      if (file.owner_id !== product.owner_id) return json({ error: "Download ownership could not be verified." }, 403);
      if (file.storage_provider === "b2") {
        if (!b2Config || !b2Client || !file.storage_etag || file.sha256 !== null) return json({ error: "The B2 file verification metadata is incomplete." }, 503);
        const verified = await validateB2Object(b2Client, b2Config, {
          key: file.storage_path,
          ownerId: product.owner_id,
          submissionId: product.submission_id,
          filename: file.original_filename,
          expectedSize: Number(file.byte_size),
          expectedEtag: file.storage_etag,
        });
        if (verified.byteSize !== Number(file.byte_size) || verified.contentType !== file.content_type) {
          return json({ error: "The B2 file no longer matches its verified listing metadata." }, 403);
        }
        const url = await signB2Download(b2Client, b2Config, file.storage_path, file.original_filename);
        downloads.push({ filename: file.original_filename, bytes: file.byte_size, url, expiresInSeconds: 60 });
      } else if (file.storage_provider === "supabase") {
        const { data, error } = await context.admin.storage.from("submission-quarantine").createSignedUrl(file.storage_path, 60, { download: file.original_filename });
        if (error || !data?.signedUrl) return json({ error: "A temporary download link could not be issued." }, 503);
        downloads.push({ filename: file.original_filename, bytes: file.byte_size, url: data.signedUrl, expiresInSeconds: 60 });
      } else {
        return json({ error: "This product uses an unsupported storage provider." }, 503);
      }
    }
    await context.admin.from("payment_audit_logs").insert({ actor_id: context.user.id, action: "authorized_product_download", details: { product_id: productId, file_count: downloads.length } });
    return json({ productName: product.name, downloads });
  } catch {
    return json({ error: "Download authorization failed." }, 400);
  }
});
