import { clientsFor, isResponse, json } from "../_shared/http.ts";

Deno.serve(async (request) => {
  const context = await clientsFor(request);
  if (isResponse(context)) return context;
  try {
    const { submissionId } = await request.json();
    const { data: submission, error: lookupError } = await context.admin.from("product_submissions")
      .select("id,status").eq("id", submissionId).eq("owner_id", context.user.id).maybeSingle();
    if (lookupError || !submission) return json({ error: "Submission not found." }, 404);
    if (!["draft", "rejected", "uploading"].includes(submission.status)) return json({ error: "This submission cannot accept uploads." }, 409);
    if (submission.status !== "uploading") {
      const { error } = await context.admin.from("product_submissions").update({ status: "uploading" })
        .eq("id", submissionId).eq("owner_id", context.user.id);
      if (error) return json({ error: error.message }, 400);
    }
    return json({ status: "uploading" });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Upload could not be started." }, 400);
  }
});
