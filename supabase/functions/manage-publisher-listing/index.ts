import { clientsFor, isResponse, json } from "../_shared/http.ts";

function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value);
}

Deno.serve(async (request) => {
  const context = await clientsFor(request);
  if (isResponse(context)) return context;
  try {
    const body = await request.json();
    if (!isUuid(body.productId)) return json({ error: "Choose a valid listing." }, 400);
    if (body.action !== "update" && body.action !== "remove") return json({ error: "Choose a supported listing action." }, 400);
    if (body.action === "update" && (!body.listing || typeof body.listing !== "object" || Array.isArray(body.listing))) {
      return json({ error: "Add the listing information you want to save." }, 400);
    }

    const { data, error } = await context.admin.rpc("manage_publisher_listing", {
      _owner_id: context.user.id,
      _product_id: body.productId,
      _action: body.action,
      _listing: body.action === "update" ? body.listing : {},
    });
    if (error) {
      const message = error.message;
      const expectedMessages = [
        "Publisher listing not found",
        "An approved publisher listing is required",
        "This listing is not currently live",
        "Only live listings can be edited",
        "Listing details are required",
        "Check required fields and their length limits",
        "Choose a valid license type",
        "The official website must use HTTPS",
        "Choose a game category",
        "Choose a software category",
        "Choose supported operating systems",
        "Choose at least one operating system",
        "Choose a valid listing availability",
        "Paid listings need a valid Gumroad product page",
      ];
      const knownMessage = expectedMessages.find((entry) => message.includes(entry));
      return json({ error: knownMessage ?? "The listing could not be updated. Please try again." }, knownMessage ? 400 : 409);
    }
    return json(data ?? { productId: body.productId });
  } catch {
    return json({ error: "The listing request could not be completed." }, 400);
  }
});
