import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { clientsFor, isResponse, json } from "../_shared/http.ts";
import { processPrivateScan } from "../_shared/process-private-scan.ts";
import { publishScannedSubmission } from "../_shared/publish-scanned-submission.ts";

Deno.serve(async (request) => {
  const context = await clientsFor(request);
  if (isResponse(context)) return context;
  try {
    const { submissionId, rightsConfirmed, metadata } = await request.json();
    if (rightsConfirmed !== true) return json({ error: "Confirm distribution rights before submitting." }, 400);
    const { data: submission, error: readError } = await context.admin.from("product_submissions")
      .select("id,owner_id,status,private_scan_consent_at").eq("id", submissionId).eq("owner_id", context.user.id).maybeSingle();
    if (readError || !submission) return json({ error: "Submission not found." }, 404);
    if (!["draft", "uploading", "rejected"].includes(submission.status)) return json({ error: "This submission is not available for review submission." }, 409);
    if (!submission.private_scan_consent_at) return json({ error: "Accept private malware scanning before submitting." }, 400);
    const { data: files, error: filesError } = await context.admin.from("submission_files")
      .select("id,file_kind,malware_scan_status,safety_status").eq("submission_id", submissionId);
    if (filesError || !(files ?? []).some((file) => file.file_kind === "distribution")) return json({ error: "Upload at least one distribution file first." }, 400);
    if ((files ?? []).some((file) => file.malware_scan_status === "infected" || file.malware_scan_status === "error")) {
      return json({ error: "A submitted file did not pass ClamAV checks. Remove or replace the file before submitting again." }, 409);
    }
    if (!metadata || typeof metadata !== "object") return json({ error: "Product metadata is required." }, 400);
    const requiredText = ["publisherName", "contactEmail", "name", "category", "shortDescription", "description", "version", "license"];
    if (requiredText.some((key) => typeof metadata[key] !== "string" || !metadata[key].trim())) return json({ error: "Complete all required publisher and product fields." }, 400);
    if (!String(metadata.contactEmail).includes("@")) return json({ error: "Enter a valid publisher contact email." }, 400);
    if (metadata.type !== "game" && metadata.type !== "software") return json({ error: "Choose a valid product type." }, 400);
    const pricingStatus = metadata.pricingStatus;
    const priceAmountMinor = metadata.priceAmountMinor;
    if (!(["free", "paid", "unlisted"] as unknown[]).includes(pricingStatus)) return json({ error: "Choose a valid product price." }, 400);
    if (pricingStatus === "paid" && (!Number.isSafeInteger(priceAmountMinor) || Number(priceAmountMinor) < 100 || Number(priceAmountMinor) > 100000000)) {
      return json({ error: "Paid listings must have a price from ₹1 to ₹1,000,000." }, 400);
    }
    if (pricingStatus !== "paid" && priceAmountMinor !== null) return json({ error: "Only paid listings can include a price." }, 400);
    if (pricingStatus === "paid") {
      const { data: paymentConnection, error: connectionError } = await context.admin.from("publisher_payment_connections")
        .select("status,provider_status").eq("user_id", context.user.id).maybeSingle();
      if (connectionError || paymentConnection?.status !== "connected" || paymentConnection.provider_status !== "ACTIVE") {
        return json({ error: "Connect and verify your Cashfree seller settlement account before submitting a paid product. Free products remain available." }, 409);
      }
    }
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
      pricing_status: pricingStatus,
      price_amount_minor: pricingStatus === "paid" ? Number(priceAmountMinor) : null,
      pricing_currency: "INR",
      status: "pending_review", rights_confirmed: true, rejection_reason: null,
    }).eq("id", submissionId).eq("owner_id", context.user.id);
    if (error) return json({ error: error.message }, 400);
    const scanComplete = (files ?? []).every((file) => file.malware_scan_status === "clean" && file.safety_status === "scanned");
    if (!scanComplete) {
      for (const file of files ?? []) {
        EdgeRuntime.waitUntil(processPrivateScan(context.admin, file.id, context.user.id).catch((scanError) => {
          console.error("Private ClamAV scan task failed", scanError instanceof Error ? scanError.message : "unknown error");
        }));
      }
      return json({ status: "pending_review", scanStatus: "pending" });
    }
    const published = await publishScannedSubmission(context.admin, submissionId);
    return json({ status: published.status, productId: published.productId });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Submission could not be sent." }, 400);
  }
});
