import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { clientsFor, isResponse, json } from "../_shared/http.ts";
import { publishVerifiedSubmission } from "../_shared/publish-verified-submission.ts";

function normalizeGumroadProductUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    const allowedHost = url.hostname === "gumroad.com" || /^[a-z0-9-]+\.gumroad\.com$/i.test(url.hostname);
    if (url.protocol !== "https:" || !allowedHost || url.username || url.password || url.port || url.search || url.hash) return null;
    if (!/^\/l\/[a-z0-9_-]+\/?$/i.test(url.pathname)) return null;
    return url.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}

Deno.serve(async (request) => {
  const context = await clientsFor(request);
  if (isResponse(context)) return context;
  try {
    const { submissionId, rightsConfirmed, gumroadRightsConfirmed, privateScanConsentConfirmed, metadata } = await request.json();
    if (rightsConfirmed !== true) return json({ error: "Confirm distribution rights before submitting." }, 400);
    if (privateScanConsentConfirmed !== true) return json({ error: "Confirm private malware screening before submitting." }, 400);
    const { data: submission, error: readError } = await context.admin.from("product_submissions")
      .select("id,owner_id,status,private_scan_consent_at").eq("id", submissionId).eq("owner_id", context.user.id).maybeSingle();
    if (readError || !submission) return json({ error: "Submission not found." }, 404);
    if (!["draft", "uploading", "rejected"].includes(submission.status)) return json({ error: "This submission is not available for review submission." }, 409);
    const { data: files, error: filesError } = await context.admin.from("submission_files")
      .select("id,file_kind,malware_scan_status,safety_status,scan_engine_count,scan_detected_count,scan_engine_version,scan_sha256,scan_started_at,scan_completed_at").eq("submission_id", submissionId);
    if (filesError || !(files ?? []).some((file) => file.file_kind === "distribution")) return json({ error: "Upload at least one distribution file first." }, 400);
    if ((files ?? []).some((file) => file.file_kind === "distribution" && (file.malware_scan_status === "infected" || file.malware_scan_status === "error"))) {
      return json({ error: "A file did not complete screening or was flagged. Remove or replace it before submitting again." }, 409);
    }
    if ((files ?? []).some((file) => !(
      (file.malware_scan_status === "not_configured" && file.safety_status === "unverified")
      || (file.malware_scan_status === "pending" && file.safety_status === "quarantined")
      || (file.malware_scan_status === "clean" && file.safety_status === "scanned")
    ))) return json({ error: "One or more files are in an incomplete legacy state. Remove them and upload fresh copies." }, 409);
    if (!metadata || typeof metadata !== "object") return json({ error: "Product metadata is required." }, 400);
    const requiredText = ["publisherName", "contactEmail", "name", "category", "shortDescription", "description", "version", "license"];
    if (requiredText.some((key) => typeof metadata[key] !== "string" || !metadata[key].trim())) return json({ error: "Complete all required publisher and product fields." }, 400);
    if (!String(metadata.contactEmail).includes("@")) return json({ error: "Enter a valid publisher contact email." }, 400);
    if (metadata.type !== "game" && metadata.type !== "software") return json({ error: "Choose a valid product type." }, 400);
    const pricingStatus = metadata.pricingStatus;
    const priceAmountMinor = metadata.priceAmountMinor;
    if (!(["free", "paid", "unlisted"] as unknown[]).includes(pricingStatus)) return json({ error: "Choose a valid product price." }, 400);
    const externalCheckoutUrl = pricingStatus === "paid" ? normalizeGumroadProductUrl(metadata.externalCheckoutUrl) : null;
    if (pricingStatus === "paid" && !externalCheckoutUrl) return json({ error: "Paid listings require a valid HTTPS Gumroad product page." }, 400);
    if (pricingStatus === "paid" && gumroadRightsConfirmed !== true) return json({ error: "Confirm that you control the Gumroad page and have rights to sell this product there." }, 400);
    if (priceAmountMinor !== null) return json({ error: "Softish does not store an external seller's checkout price. Gumroad displays the current total." }, 400);
    if (pricingStatus !== "paid" && metadata.externalCheckoutUrl) return json({ error: "External checkout links are only accepted for paid listings." }, 400);
    const categories = metadata.type === "game"
      ? ["Action", "Adventure", "RPG", "Strategy", "Simulation", "Racing", "Horror", "Indie", "Other"]
      : ["Development", "Video editing", "Image editing", "3D and animation", "Productivity", "Audio", "Utilities", "Security", "Other"];
    if (!categories.includes(String(metadata.category))) return json({ error: "Choose a valid category for this product type." }, 400);
    if (!Array.isArray(metadata.operatingSystems) || !metadata.operatingSystems.length || metadata.operatingSystems.some((system: unknown) => !["Windows", "macOS", "Linux"].includes(String(system)))) return json({ error: "Choose at least one supported operating system." }, 400);
    if (!["open-source", "freeware", "free-commercial", "paid-commercial", "unknown"].includes(String(metadata.licenseType))) return json({ error: "Choose a valid license category." }, 400);
    if (String(metadata.shortDescription).length < 20 || String(metadata.shortDescription).length > 240 || String(metadata.description).length < 40 || String(metadata.description).length > 8000) return json({ error: "Descriptions are outside the allowed length." }, 400);
    if (metadata.officialWebsite) {
      try { if (!["https:", "http:"].includes(new URL(String(metadata.officialWebsite)).protocol)) throw new Error(); }
      catch { return json({ error: "The official website must be a valid HTTP or HTTPS URL." }, 400); }
    }
    const { error } = await context.admin.from("product_submissions").update({
      publisher_name: String(metadata.publisherName ?? "").trim(),
      contact_email: String(metadata.contactEmail ?? "").trim(),
      product_name: String(metadata.name ?? "").trim(),
      product_type: metadata.type,
      category: String(metadata.category ?? "").trim(),
      short_description: String(metadata.shortDescription ?? "").trim(),
      description: String(metadata.description ?? "").trim(),
      version: String(metadata.version ?? "").trim(),
      operating_systems: Array.isArray(metadata.operatingSystems) ? metadata.operatingSystems : [],
      license: String(metadata.license ?? "").trim(),
      license_type: metadata.licenseType,
      official_website: String(metadata.officialWebsite ?? "").trim() || null,
      external_checkout_url: externalCheckoutUrl,
      pricing_status: pricingStatus,
      price_amount_minor: null,
      pricing_currency: "INR",
      status: "pending_review", rights_confirmed: true, private_scan_consent_at: new Date().toISOString(), rejection_reason: null,
    }).eq("id", submissionId).eq("owner_id", context.user.id);
    if (error) return json({ error: error.message }, 400);
    const distributionFiles = (files ?? []).filter((file) => file.file_kind === "distribution");
    const allClean = distributionFiles.every((file) => file.malware_scan_status === "clean" && file.safety_status === "scanned"
      && file.scan_engine_count === 1 && file.scan_detected_count === 0 && Boolean(file.scan_engine_version)
      && Boolean(file.scan_sha256) && Boolean(file.scan_started_at) && Boolean(file.scan_completed_at));
    if (!allClean) return json({ status: "pending_review", scanStatus: "pending", fileIds: distributionFiles.map((file) => file.id) });
    const published = await publishVerifiedSubmission(context.admin, submissionId);
    return json({ status: published.status, productId: published.productId });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Submission could not be sent." }, 400);
  }
});
