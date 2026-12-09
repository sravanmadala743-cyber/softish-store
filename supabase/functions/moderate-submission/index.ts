import { clientsFor, isResponse, json } from "../_shared/http.ts";
import { validateUploadedImage } from "../_shared/file-validation.ts";

const actions = new Set(["under_review", "approve", "reject", "suspend", "remove"]);
const PRIVATE_BUCKET = "submission-quarantine";
const PUBLIC_BUCKET = "published-product-banners";
type ArtworkKind = "banner" | "icon" | "screenshot";

Deno.serve(async (request) => {
  const context = await clientsFor(request);
  if (isResponse(context)) return context;
  const promotedPaths: string[] = [];
  try {
    const { submissionId, action, reason = null } = await request.json();
    if (!/^[0-9a-f-]{36}$/i.test(String(submissionId ?? "")) || !actions.has(action)) return json({ error: "Invalid moderation request." }, 400);
    const { data: role, error: roleError } = await context.admin.from("admin_roles").select("role").eq("user_id", context.user.id).maybeSingle();
    if (roleError || role?.role !== "admin") return json({ error: "Administrator access is required." }, 403);

    let bannerPath: string | null = null;
    let iconPath: string | null = null;
    let screenshotPaths: string[] = [];
    let oldArtworkPaths: string[] = [];
    if (action === "approve") {
      const { data: files, error: fileError } = await context.admin.from("submission_files")
        .select("storage_path,original_filename,sha256,file_kind")
        .eq("submission_id", submissionId).in("file_kind", ["banner", "icon", "screenshot"])
        .order("created_at", { ascending: true });
      if (fileError) return json({ error: fileError.message }, 400);
      if ((files ?? []).filter((file) => file.file_kind === "screenshot").length > 8) throw new Error("A listing can include up to eight screenshots.");

      for (const file of files ?? []) {
        const kind = file.file_kind as ArtworkKind;
        if (!["banner", "icon", "screenshot"].includes(kind)) throw new Error("The submission contains an unsupported artwork type.");
        const { data: blob, error: downloadError } = await context.admin.storage.from(PRIVATE_BUCKET).download(file.storage_path);
        if (downloadError || !blob) throw new Error(`The private ${kind} image could not be read for review.`);
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const verified = await validateUploadedImage(file.original_filename, bytes, kind);
        if (verified.sha256 !== file.sha256) throw new Error(`The ${kind} image no longer matches its validated file hash.`);

        const extension = file.original_filename.split(".").at(-1)?.toLowerCase();
        const publicPath = `${submissionId}/${crypto.randomUUID()}.${extension}`;
        const { error: uploadError } = await context.admin.storage.from(PUBLIC_BUCKET).upload(publicPath, bytes, {
          contentType: verified.contentType, cacheControl: "3600", upsert: false,
        });
        if (uploadError) throw new Error(`Product artwork could not be published: ${uploadError.message}`);
        promotedPaths.push(publicPath);
        if (kind === "banner") bannerPath = publicPath;
        else if (kind === "icon") iconPath = publicPath;
        else screenshotPaths.push(publicPath);
      }
    }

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
      _action: action,
      _reason: typeof reason === "string" ? reason : null,
      _banner_path: action === "approve" ? bannerPath : null,
      _icon_path: action === "approve" ? iconPath : null,
      _screenshot_paths: action === "approve" ? screenshotPaths : null,
    });
    if (error) {
      if (promotedPaths.length) await context.admin.storage.from(PUBLIC_BUCKET).remove(promotedPaths);
      return json({ error: error.message }, 400);
    }

    let artworkRemoved = true;
    if (oldArtworkPaths.length) {
      const { error: removeError } = await context.admin.storage.from(PUBLIC_BUCKET).remove(oldArtworkPaths);
      artworkRemoved = !removeError;
    }
    return json({ success: true, productId: data, artworkRemoved });
  } catch (error) {
    if (promotedPaths.length) await context.admin.storage.from(PUBLIC_BUCKET).remove(promotedPaths);
    return json({ error: error instanceof Error ? error.message : "Moderation action failed." }, 400);
  }
});
