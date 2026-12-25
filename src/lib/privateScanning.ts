import { supabase } from "./supabase";

async function edgeErrorMessage(error: unknown) {
  if (error && typeof error === "object" && "context" in error) {
    const response = (error as { context?: unknown }).context;
    if (response instanceof Response) {
      try { const body = await response.clone().json() as { error?: string }; if (body.error) return body.error; } catch { /* fall through to SDK text */ }
    }
  }
  return error instanceof Error ? error.message : "The private scan could not be queued.";
}

export async function scanPrivateFile(fileId: string, options: { retryScan?: boolean; consentConfirmed?: boolean } = {}) {
  if (!supabase) throw new Error("Supabase is not configured.");
  const { data, error } = await supabase.functions.invoke("scan-submission-file", {
    body: { fileId, retryScan: options.retryScan === true, privateScanConsentConfirmed: options.consentConfirmed === true },
  });
  if (error) throw new Error(await edgeErrorMessage(error));
  if (data?.error) throw new Error(String(data.error));
  if (data?.status === "infected" || data?.status === "error") {
    throw new Error("A file did not pass private malware screening. It remains private.");
  }
  return String(data?.status ?? "pending");
}
