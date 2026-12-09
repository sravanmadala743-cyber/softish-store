const MAX_SCANNER_FILE_BYTES = 50 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 120_000;

export type ClamAvVerdict = {
  verdict: "clean" | "infected" | "error";
  sha256: string;
  engineVersion: string;
  detection?: string;
};

function scannerConfiguration() {
  const endpoint = Deno.env.get("CLAMAV_SCANNER_URL")?.trim();
  const token = Deno.env.get("CLAMAV_SCANNER_TOKEN")?.trim();
  if (!endpoint || !token) {
    throw new Error("ClamAV scanning is not configured. Set CLAMAV_SCANNER_URL and CLAMAV_SCANNER_TOKEN as Supabase Function Secrets.");
  }
  const url = new URL(endpoint);
  if (url.protocol !== "https:") throw new Error("The ClamAV scanner endpoint must use HTTPS.");
  return { endpoint: url.toString().replace(/\/$/, ""), token };
}

async function scannerFetch(path: string, init: RequestInit = {}) {
  const { endpoint, token } = scannerConfiguration();
  return fetch(`${endpoint}${path}`, {
    ...init,
    headers: { ...init.headers, Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
}

async function readScannerJson<T>(response: Response): Promise<T> {
  let body: unknown;
  try { body = await response.json(); } catch { throw new Error("The ClamAV scanner returned an invalid response."); }
  if (!response.ok) throw new Error("ClamAV could not complete the scan. The file remains quarantined.");
  return body as T;
}

export async function assertClamAvAvailable() {
  scannerConfiguration();
  let response: Response;
  try { response = await scannerFetch("/readyz", { method: "GET" }); }
  catch { throw new Error("The private ClamAV scanner is unreachable. Uploads remain disabled until it is available."); }
  const result = await readScannerJson<{ ready?: boolean; engineVersion?: string }>(response);
  if (result.ready !== true || !result.engineVersion) throw new Error("The ClamAV engine or signature database is not ready.");
}

export async function scanWithClamAv(bytes: Uint8Array): Promise<ClamAvVerdict> {
  if (bytes.byteLength < 1 || bytes.byteLength > MAX_SCANNER_FILE_BYTES) throw new Error("The scanner accepts files up to 50 MiB.");
  const response = await scannerFetch("/scan", {
    method: "POST",
    headers: {
      "Content-Type": "application/octet-stream",
    },
    body: bytes,
  });
  const result = await readScannerJson<ClamAvVerdict>(response);
  if (!(["clean", "infected", "error"] as const).includes(result.verdict)
      || !/^[0-9a-f]{64}$/.test(result.sha256)
      || typeof result.engineVersion !== "string"
      || result.engineVersion.length > 160) {
    throw new Error("The ClamAV scanner returned incomplete scan metadata.");
  }
  return result;
}
