import { clientsFor, isResponse, json } from "../_shared/http.ts";
import { assertClamAvAvailable } from "../_shared/clamav.ts";

Deno.serve(async (request) => {
  const context = await clientsFor(request);
  if (isResponse(context)) return context;
  try {
    await assertClamAvAvailable();
    const { submissionId, rightsConfirmed, privateScanConsentConfirmed } = await request.json();
    if (rightsConfirmed !== true) return json({ error: "Confirm that you have permission to distribute these files before uploading." }, 400);
    if (privateScanConsentConfirmed !== true) return json({ error: "Confirm that distribution files will be screened privately before publication." }, 400);
    const { data: submission, error: lookupError } = await context.admin.from("product_submissions")
      .select("id,status").eq("id", submissionId).eq("owner_id", context.user.id).maybeSingle();
    if (lookupError || !submission) return json({ error: "Submission not found." }, 404);
    if (!["draft", "rejected", "uploading"].includes(submission.status)) return json({ error: "This submission cannot accept uploads." }, 409);
    if (submission.status !== "uploading") {
      const { error } = await context.admin.from("product_submissions").update({
        status: "uploading", rights_confirmed: true, private_scan_consent_at: new Date().toISOString(),
      })
        .eq("id", submissionId).eq("owner_id", context.user.id);
      if (error) return json({ error: error.message }, 400);
    } else {
      const { error } = await context.admin.from("product_submissions").update({
        rights_confirmed: true, private_scan_consent_at: new Date().toISOString(),
      }).eq("id", submissionId).eq("owner_id", context.user.id);
      if (error) return json({ error: error.message }, 400);
    }
    return json({ status: "uploading" });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Upload could not be started." }, 400);
  }
});
