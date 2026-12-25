export type ClamAvSettings = {
  ticketSecret: string;
  callbackSecret: string;
  workerSecret: string;
};

export function clamAvSettings(): ClamAvSettings {
  const ticketSecret = Deno.env.get("SCAN_TICKET_SECRET")?.trim() ?? "";
  const callbackSecret = Deno.env.get("SCAN_CALLBACK_SECRET")?.trim() ?? "";
  const workerSecret = Deno.env.get("SCAN_WORKER_SECRET")?.trim() ?? "";
  const secrets = [ticketSecret, callbackSecret, workerSecret];
  if (secrets.some((secret) => secret.length < 32) || new Set(secrets).size !== secrets.length) {
    throw new Error("Private ClamAV queue secrets are not configured safely.");
  }
  return { ticketSecret, callbackSecret, workerSecret };
}

// The actual runner is a free GitHub Actions job. Edge Functions can validate
// that the queue secrets are present, but cannot promise when GitHub will run it.
export function assertClamAvAvailable() {
  clamAvSettings();
}
