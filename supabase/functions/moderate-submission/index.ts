import { clientsFor, isResponse, json } from "../_shared/http.ts";

const actions = new Set(["reject", "suspend", "remove"]);
type ModerationAction = "reject" | "suspend" | "remove";
const PUBLIC_BUCKET = "published-product-banners";

Deno.serve(async (request) => {
  const context = await clientsFor(request);
  if (isResponse(context)) return context;
  try {
    const { submissionId, action, reason = null } = await request.json();
    if (!/^[0-9a-f-]{36}$/i.test(String(submissionId ?? "")) || typeof action !== "string" || !actions.has(action)) {
      return json({ error: "Invalid moderation request." }, 400);
    }
    const { data: role, error: roleError } = await context.admin.from("admin_roles")
      .select("role").eq("user_id", context.user.id).maybeSingle();
    if (roleError || role?.role !== "admin") return json({ error: "Administrator access is required." }, 403);

    let oldArtworkPaths: string[] = [];
    if (action === "suspend" || action === "remove") {
      const { data: product, error: productError } = await context.admin.from("products")
        .select("banner_path,icon_path,screenshot_paths").eq("submission_id", submissionId).maybeSingle();
      if (productError) return json({ error: productError.message }, 400);
      oldArtworkPaths = [product?.banner_path, product?.icon_path, ...(product?.screenshot_paths ?? [])]
        .filter((path): path is string => Boolean(path));
    }

    const { data, error } = await context.admin.rpc("moderate_submission", {
      _submission_id: submissionId,
      _admin_id: context.user.id,
      _action: action as ModerationAction,
      _reason: typeof reason === "string" ? reason : null,
      _banner_path: null,
      _icon_path: null,
      _screenshot_paths: null,
    });
    if (error) return json({ error: error.message }, 400);

    let artworkRemoved = true;
    if (oldArtworkPaths.length) {
      const { error: removeError } = await context.admin.storage.from(PUBLIC_BUCKET).remove(oldArtworkPaths);
      artworkRemoved = !removeError;
    }
    return json({ success: true, productId: data, artworkRemoved });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Moderation action failed." }, 400);
  }
});
