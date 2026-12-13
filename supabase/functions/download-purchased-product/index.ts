import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { clientsFor, isResponse, json } from "../_shared/http.ts";
import { canGrantDownload } from "../_shared/payment-core.mjs";

Deno.serve(async (request) => {
  const context = await clientsFor(request);
  if (isResponse(context)) return context;
  try {
    const { productId } = await request.json();
    if (typeof productId !== "string" || !/^[0-9a-f-]{36}$/i.test(productId)) return json({ error: "Choose a valid product." }, 400);
    const { data: product, error: productError } = await context.admin.from("products")
      .select("id,name,status,submission_id,pricing_status").eq("id", productId).maybeSingle();
    if (productError || !product || product.status !== "active") return json({ error: "This product is not available." }, 404);
    let hasEntitlement = false;
    if (product.pricing_status !== "free") {
      const { data: entitlement, error: entitlementError } = await context.admin.from("purchase_entitlements")
        .select("id").eq("product_id", productId).eq("buyer_id", context.user.id).is("revoked_at", null).maybeSingle();
      if (entitlementError || !entitlement) return json({ error: "A verified purchase is required before downloading this product." }, 403);
      hasEntitlement = true;
    }
    const { data: files, error: filesError } = await context.admin.from("submission_files")
      .select("id,storage_path,original_filename,byte_size,malware_scan_status,safety_status")
      .eq("submission_id", product.submission_id).eq("file_kind", "distribution")
      .eq("malware_scan_status", "clean").eq("safety_status", "scanned");
    if (filesError || !files?.length) return json({ error: "No verified download files are available." }, 404);
    if (files.some(() => !canGrantDownload({ productStatus: product.status, pricingStatus: product.pricing_status, entitlement: hasEntitlement, malwareScanStatus: "clean", safetyStatus: "scanned" }))) {
      return json({ error: "Download access is not authorized." }, 403);
    }
    const downloads = [];
    for (const file of files) {
      const { data, error } = await context.admin.storage.from("submission-quarantine").createSignedUrl(file.storage_path, 60, { download: file.original_filename });
      if (error || !data?.signedUrl) return json({ error: "A temporary download link could not be issued." }, 503);
      downloads.push({ filename: file.original_filename, bytes: file.byte_size, url: data.signedUrl, expiresInSeconds: 60 });
    }
    await context.admin.from("payment_audit_logs").insert({ actor_id: context.user.id, action: "authorized_product_download", details: { product_id: productId, file_count: downloads.length } });
    return json({ productName: product.name, downloads });
  } catch {
    return json({ error: "Download authorization failed." }, 400);
  }
});
