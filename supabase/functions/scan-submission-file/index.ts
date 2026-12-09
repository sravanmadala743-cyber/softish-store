import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { clientsFor, isResponse, json } from "../_shared/http.ts";
import { processPrivateScan } from "../_shared/process-private-scan.ts";

Deno.serve(async (request) => {
  const context = await clientsFor(request);
  if (isResponse(context)) return context;
  try {
    const { fileId } = await request.json();
    if (!/^[0-9a-f-]{36}$/i.test(String(fileId ?? ""))) return json({ error: "Invalid file reference." }, 400);
    const { data: file, error: fileError } = await context.admin.from("submission_files")
      .select("id,submission_id,owner_id,malware_scan_status")
      .eq("id", fileId).eq("owner_id", context.user.id).maybeSingle();
    if (fileError || !file) return json({ error: "Scanned file not found." }, 404);
    const { data: submission, error: submissionError } = await context.admin.from("product_submissions")
      .select("id,status").eq("id", file.submission_id).eq("owner_id", context.user.id).maybeSingle();
    if (submissionError || !submission) return json({ error: "Submission not found." }, 404);
    if (file.malware_scan_status === "pending" || submission.status === "pending_review") {
      EdgeRuntime.waitUntil(processPrivateScan(context.admin, file.id, context.user.id).catch((scanError) => {
        console.error("Private ClamAV scan task failed", scanError instanceof Error ? scanError.message : "unknown error");
      }));
    }
    return json({ status: file.malware_scan_status });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "The ClamAV scan could not be checked." }, 503);
  }
});
