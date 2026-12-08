import { clientsFor, isResponse, json } from "../_shared/http.ts";

const actions = new Set(["under_review", "approve", "reject", "suspend", "remove"]);

Deno.serve(async (request) => {
  const context = await clientsFor(request);
  if (isResponse(context)) return context;
  try {
    const { submissionId, action, reason = null } = await request.json();
    if (!/^[0-9a-f-]{36}$/i.test(String(submissionId ?? "")) || !actions.has(action)) return json({ error: "Invalid moderation request." }, 400);
    const { data: role, error: roleError } = await context.admin.from("admin_roles").select("role").eq("user_id", context.user.id).maybeSingle();
    if (roleError || role?.role !== "admin") return json({ error: "Administrator access is required." }, 403);
    const { data, error } = await context.admin.rpc("moderate_submission", {
      _submission_id: submissionId,
      _admin_id: context.user.id,
      _action: action,
      _reason: typeof reason === "string" ? reason : null,
    });
    if (error) return json({ error: error.message }, 400);
    return json({ success: true, productId: data });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Moderation action failed." }, 400);
  }
});
