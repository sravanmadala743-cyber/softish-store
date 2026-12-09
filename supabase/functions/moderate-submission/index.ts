import { clientsFor, isResponse, json } from "../_shared/http.ts";
import { validateUploadedBanner } from "../_shared/file-validation.ts";

const actions = new Set(["under_review", "approve", "reject", "suspend", "remove"]);
const PRIVATE_BUCKET = "submission-quarantine";
const PUBLIC_BUCKET = "published-product-banners";

Deno.serve(async (request) => {
  const context = await clientsFor(request);
  if (isResponse(context)) return context;
  let promotedBannerPath: string | null = null;
  try {
    const { submissionId, action, reason = null } = await request.json();
    if (!/^[0-9a-f-]{36}$/i.test(String(submissionId ?? "")) || !actions.has(action)) return json({ error: "Invalid moderation request." }, 400);
    const { data: role, error: roleError } = await context.admin.from("admin_roles").select("role").eq("user_id", context.user.id).maybeSingle();
    if (roleError || role?.role !== "admin") return json({ error: "Administrator access is required." }, 403);

    let oldBannerPath: string | null = null;
    if (action === "approve") {
      const { data: banner, error: bannerError } = await context.admin.from("submission_files")
        .select("storage_path,original_filename,sha256,file_kind")
        .eq("submission_id", submissionId).eq("file_kind", "banner").maybeSingle();
      if (bannerError) return json({ error: bannerError.message }, 400);
      if (banner) {
        const { data: blob, error: downloadError } = await context.admin.storage.from(PRIVATE_BUCKET).download(banner.storage_path);
        if (downloadError || !blob) return json({ error: "The private banner could not be read for review." }, 400);
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const verified = await validateUploadedBanner(banner.original_filename, bytes);
        if (verified.sha256 !== banner.sha256) return json({ error: "Banner artwork no longer matches its validated file hash." }, 400);
        const extension = banner.original_filename.split(".").at(-1)?.toLowerCase();
        promotedBannerPath = `${submissionId}/${crypto.randomUUID()}.${extension}`;
        const { error: uploadError } = await context.admin.storage.from(PUBLIC_BUCKET).upload(promotedBannerPath, bytes, {
          contentType: verified.contentType, cacheControl: "3600", upsert: false,
        });
        if (uploadError) { promotedBannerPath = null; return json({ error: `Banner artwork could not be published: ${uploadError.message}` }, 400); }
      }
    }

    if (action === "suspend" || action === "remove") {
      const { data: product, error: productError } = await context.admin.from("products")
        .select("banner_path").eq("submission_id", submissionId).maybeSingle();
      if (productError) return json({ error: productError.message }, 400);
      oldBannerPath = product?.banner_path ?? null;
    }

    const { data, error } = await context.admin.rpc("moderate_submission", {
      _submission_id: submissionId,
      _admin_id: context.user.id,
      _action: action,
      _reason: typeof reason === "string" ? reason : null,
      _banner_path: action === "approve" ? promotedBannerPath : null,
    });
    if (error) {
      if (promotedBannerPath) await context.admin.storage.from(PUBLIC_BUCKET).remove([promotedBannerPath]);
      return json({ error: error.message }, 400);
    }

    let artworkRemoved = true;
    if (oldBannerPath) {
      const { error: removeError } = await context.admin.storage.from(PUBLIC_BUCKET).remove([oldBannerPath]);
      artworkRemoved = !removeError;
    }
    return json({ success: true, productId: data, artworkRemoved });
  } catch (error) {
    if (promotedBannerPath) {
      const context = await clientsFor(request);
      if (!isResponse(context)) await context.admin.storage.from(PUBLIC_BUCKET).remove([promotedBannerPath]);
    }
    return json({ error: error instanceof Error ? error.message : "Moderation action failed." }, 400);
  }
});
