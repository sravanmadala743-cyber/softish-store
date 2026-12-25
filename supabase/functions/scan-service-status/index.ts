import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { clientsFor, isResponse, json } from "../_shared/http.ts";
import { assertClamAvAvailable } from "../_shared/clamav.ts";

Deno.serve(async (request) => {
  const context = await clientsFor(request);
  if (isResponse(context)) return context;
  try {
    assertClamAvAvailable();
    return json({ ready: true, engine: "ClamAV", mode: "github-actions-queue", scheduleMinutes: 5 });
  } catch {
    return json({ ready: false, engine: "ClamAV", message: "Private screening is not configured. Distribution uploads remain disabled." }, 503);
  }
});
