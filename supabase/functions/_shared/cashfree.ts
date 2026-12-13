import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { asMinorUnits, verifyCashfreeCapture, verifyCashfreeWebhookSignature } from "./payment-core.mjs";

export { asMinorUnits, verifyCashfreeCapture, verifyCashfreeWebhookSignature };

export type CashfreeConfig = {
  environment: "sandbox" | "production";
  apiBase: string;
  apiVersion: string;
  clientId: string;
  clientSecret: string;
  publicUrl: string;
};

export type LocalPaymentOrder = {
  id: string;
  buyer_id: string;
  publisher_id: string;
  product_id: string;
  amount_minor: number;
  seller_share_minor: number;
  platform_fee_minor: number;
  currency: string;
  provider_order_id: string;
  provider_payment_id: string | null;
  provider_vendor_id: string;
  status: string;
};

export function cashfreeConfig(): CashfreeConfig | null {
  const clientId = Deno.env.get("CASHFREE_CLIENT_ID")?.trim();
  const clientSecret = Deno.env.get("CASHFREE_CLIENT_SECRET")?.trim();
  const environment = Deno.env.get("CASHFREE_ENVIRONMENT")?.trim() === "production" ? "production" : "sandbox";
  const publicUrl = (Deno.env.get("SOFTISH_PUBLIC_URL") ?? "https://softish.store").replace(/\/$/, "");
  if (!clientId || !clientSecret || Deno.env.get("CASHFREE_EASYSPLIT_ENABLED") !== "true") return null;
  if (environment === "production" && Deno.env.get("SOFTISH_LIVE_PAYMENTS_APPROVED") !== "true") return null;
  return {
    environment,
    apiBase: environment === "production" ? "https://api.cashfree.com/pg" : "https://sandbox.cashfree.com/pg",
    apiVersion: Deno.env.get("CASHFREE_API_VERSION")?.trim() || "2026-01-01",
    clientId,
    clientSecret,
    publicUrl,
  };
}

export function paymentsEnabled() {
  return Deno.env.get("SOFTISH_PAYMENTS_ENABLED") === "true" && cashfreeConfig() !== null;
}

export function easySplitSetupEnabled() {
  return Deno.env.get("CASHFREE_EASYSPLIT_ENABLED") === "true" && cashfreeConfig() !== null;
}

export async function cashfreeRequest<T = Record<string, unknown>>(
  config: CashfreeConfig,
  path: string,
  init: RequestInit = {},
  idempotencyKey?: string,
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json");
  headers.set("x-api-version", config.apiVersion);
  headers.set("x-client-id", config.clientId);
  headers.set("x-client-secret", config.clientSecret);
  if (idempotencyKey) headers.set("x-idempotency-key", idempotencyKey);
  const response = await fetch(`${config.apiBase}${path}`, { ...init, headers });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { code?: string; type?: string } | null;
    const code = body?.code && /^[a-z0-9_-]{1,80}$/i.test(body.code) ? body.code : `http_${response.status}`;
    throw new Error(`Cashfree request failed (${code}).`);
  }
  return await response.json() as T;
}

type ProviderOrder = {
  order_id?: string;
  order_status?: string;
  order_amount?: number | string;
  order_currency?: string;
  order_splits?: Array<{ vendor_id?: string; amount?: number | string }>;
};

type ProviderPayment = {
  cf_payment_id?: string | number;
  order_id?: string;
  payment_status?: string;
  payment_amount?: number | string;
  payment_currency?: string;
  payment_group?: string;
  payment_message?: string;
  payment_completion_time?: string;
};

export async function confirmCashfreeOrder(admin: SupabaseClient, config: CashfreeConfig, order: LocalPaymentOrder, eventPaymentId?: string) {
  const [providerOrder, payments] = await Promise.all([
    cashfreeRequest<ProviderOrder>(config, `/orders/${encodeURIComponent(order.provider_order_id)}`),
    cashfreeRequest<ProviderPayment[]>(config, `/orders/${encodeURIComponent(order.provider_order_id)}/payments`),
  ]);
  const payment = verifyCashfreeCapture(providerOrder, payments, order, eventPaymentId);
  if (!payment) return false;
  const paymentId = String(payment.cf_payment_id ?? "");
  if (!paymentId) return false;
  const { error } = await admin.rpc("confirm_cashfree_payment", {
    _order_id: order.id,
    _provider_order_id: order.provider_order_id,
    _provider_payment_id: paymentId,
    _payment_status: payment.payment_status,
    _payment_amount: Number(payment.payment_amount),
    _payment_currency: payment.payment_currency,
    _provider_order_status: providerOrder.order_status,
    _provider_order_amount: Number(providerOrder.order_amount),
    _provider_order_currency: providerOrder.order_currency,
    _provider_vendor_id: providerOrder.order_splits?.[0]?.vendor_id,
    _provider_vendor_amount: Number(providerOrder.order_splits?.[0]?.amount),
  });
  if (error) throw new Error("The verified payment could not be attached to its order.");
  return true;
}
