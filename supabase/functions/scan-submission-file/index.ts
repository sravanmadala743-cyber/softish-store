import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { clientsFor, isResponse, json } from "../_shared/http.ts";
import { assertClamAvAvailable } from "../_shared/clamav.ts";

Deno.serve(async (request) => {
  const context = await clientsFor(request);
  if (isResponse(context)) return context;
  try {
    assertClamAvAvailable();
    const body = await request.json();
    const fileId = String(body.fileId ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(fileId)) return json({ error: "Choose a valid file to scan." }, 400);

    const { data: file, error: fileError } = await context.admin.from("submission_files")
      .select("id,submission_id,owner_id,file_kind,malware_scan_status,scan_started_at")
      .eq("id", fileId).eq("owner_id", context.user.id).maybeSingle();
    if (fileError || !file) return json({ error: "The private upload could not be found." }, 404);
    if (file.file_kind !== "distribution" && file.file_kind !== "patch") {
      return json({ error: "Only release files are sent to malware screening." }, 400);
    }

    const { data: submission, error: submissionError } = await context.admin.from("product_submissions")
      .select("id,status,private_scan_consent_at").eq("id", file.submission_id).eq("owner_id", context.user.id).maybeSingle();
    if (submissionError || !submission) return json({ error: "The publisher submission could not be found." }, 404);
    if (submission.status !== "pending_review" && submission.status !== "approved") {
      return json({ error: "Submit the listing or release before requesting screening." }, 409);
    }
    if (!submission.private_scan_consent_at && body.privateScanConsentConfirmed !== true) {
      return json({ error: "Confirm private screening before requesting a scan." }, 400);
    }
    if (!submission.private_scan_consent_at) {
      const { error } = await context.admin.from("product_submissions")
        .update({ private_scan_consent_at: new Date().toISOString() }).eq("id", submission.id).eq("owner_id", context.user.id);
      if (error) return json({ error: "Private screening consent could not be saved." }, 503);
    }

    if (file.malware_scan_status === "infected") return json({ status: "infected" });
    if (file.malware_scan_status === "clean") return json({ status: "clean" });

    // Retry only resets a failed or legacy-unscanned row. The GitHub Actions
    // worker claims it later; publishers never receive a scan ticket or URL.
    const staleClaim = file.malware_scan_status === "pending" && file.scan_started_at
      && Date.parse(file.scan_started_at) < Date.now() - 2 * 60 * 60 * 1000;
    if (body.retryScan === true && (file.malware_scan_status === "error" || file.malware_scan_status === "not_configured" || staleClaim)) {
      const { error } = await context.admin.from("submission_files").update({
        malware_scan_status: "pending",
        safety_status: "quarantined",
        scan_started_at: null,
        scan_completed_at: null,
        scan_request_id: null,
        scan_engine_count: null,
        scan_detected_count: null,
        scan_engine_version: null,
        scan_sha256: null,
      }).eq("id", file.id).eq("owner_id", context.user.id).eq("malware_scan_status", file.malware_scan_status);
      if (error) return json({ error: "The private file could not be queued for another scan." }, 503);
    }
    if (file.malware_scan_status === "error" && body.retryScan !== true) return json({ status: "error" });
    return json({ status: "pending", queue: "github-actions" });
  } catch {
    return json({ error: "The private file could not be added to the scan queue." }, 503);
  }
});
