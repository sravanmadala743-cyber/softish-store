import { clientsFor, isResponse, json } from "../_shared/http.ts";

Deno.serve(async (request) => {
  const context = await clientsFor(request);
  if (isResponse(context)) return context;
  try {
    const { submissionId } = await request.json();
    const { data, error } = await context.admin.from("product_submissions").update({ status: "withdrawn" })
      .eq("id", submissionId).eq("owner_id", context.user.id).eq("status", "pending_review")
      .select("id,status").maybeSingle();
    if (error) return json({ error: error.message }, 400);
    if (!data) return json({ error: "Only your pending-review submissions can be withdrawn." }, 409);
    return json({ submission: data });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Submission could not be withdrawn." }, 400);
  }
});
