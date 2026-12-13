import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { clientsFor, isResponse, json } from "../_shared/http.ts";
import { cashfreeConfig, cashfreeRequest, easySplitSetupEnabled } from "../_shared/cashfree.ts";

Deno.serve(async (request) => {
  const context = await clientsFor(request);
  if (isResponse(context)) return context;
  if (!easySplitSetupEnabled()) return json({ error: "Cashfree Easy Split onboarding is not configured for this environment." }, 503);
  try {
    const body = await request.json();
    const bankAccount = String(body.bankAccount ?? "").replace(/\s/g, "");
    const accountHolder = String(body.accountHolder ?? "").trim();
    const ifsc = String(body.ifsc ?? "").trim().toUpperCase();
    const pan = String(body.pan ?? "").trim().toUpperCase();
    const phone = String(body.phone ?? "").replace(/\D/g, "");
    const legalName = String(body.legalName ?? "").trim();
    if (bankAccount.length < 6 || bankAccount.length > 24 || !/^\d+$/.test(bankAccount)) return json({ error: "Enter a valid bank account number." }, 400);
    if (accountHolder.length < 2 || accountHolder.length > 120) return json({ error: "Enter the account holder name exactly as registered with the bank." }, 400);
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) return json({ error: "Enter a valid IFSC code." }, 400);
    if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) return json({ error: "Enter a valid PAN." }, 400);
    if (phone.length < 8 || phone.length > 12) return json({ error: "Enter a valid Indian mobile number." }, 400);
    if (legalName.length < 2 || legalName.length > 120 || !/^[\p{L}\p{N} .&/-]+$/u.test(legalName)) return json({ error: "Enter a valid business or publisher name." }, 400);
    const email = context.user.email?.trim();
    if (!email || !email.includes("@") || !context.user.email_confirmed_at) return json({ error: "Verify your account email before starting seller settlement setup." }, 400);

    const name = legalName;
    const { data: existing, error: existingError } = await context.admin.from("publisher_payment_connections")
      .select("status,vendor_id").eq("user_id", context.user.id).maybeSingle();
    if (existingError) return json({ error: "Payment connection status could not be checked." }, 500);
    if (existing && existing.status !== "disabled" && existing.status !== "connection_error") {
      return json({ error: "A Cashfree seller connection already exists. Refresh its status instead of creating another." }, 409);
    }

    const config = cashfreeConfig();
    if (!config) return json({ error: "Cashfree configuration is incomplete." }, 503);
    const vendorId = `sfv_${context.user.id.replaceAll("-", "")}_${crypto.randomUUID().slice(0, 8).replaceAll("-", "")}`;
    const { error: saveError } = await context.admin.from("publisher_payment_connections").upsert({
      user_id: context.user.id, provider: "cashfree", vendor_id: vendorId, contact_email: email,
      status: "connecting", provider_status: "PENDING", bank_last4: bankAccount.slice(-4), last_error_code: null,
    }, { onConflict: "user_id" });
    if (saveError) return json({ error: "Seller setup could not be started." }, 500);

    const response = await cashfreeRequest<{ vendor_id?: string; status?: string }>(config, "/easy-split/vendors", {
      method: "POST",
      body: JSON.stringify({
        vendor_id: vendorId, status: "ACTIVE", name, email, phone,
        verify_account: true, dashboard_access: true, schedule_option: 1,
        bank: { account_number: bankAccount, account_holder: accountHolder, ifsc },
        kyc_details: { account_type: "BUSINESS", pan },
      }),
    }, context.user.id);
    if (response.vendor_id !== vendorId || !response.status) throw new Error("Cashfree returned an incomplete seller connection.");
    const state = response.status === "ACTIVE" ? "connected" : "pending";
    const { error: updateError } = await context.admin.from("publisher_payment_connections").update({
      status: state, provider_status: response.status, last_checked_at: new Date().toISOString(),
    }).eq("user_id", context.user.id).eq("vendor_id", vendorId);
    if (updateError) throw new Error("Cashfree accepted the seller, but Softish could not save its connection status.");
    await context.admin.from("payment_audit_logs").insert({ actor_id: context.user.id, action: "seller_payment_connection_created", details: { provider: "cashfree", vendor_status: response.status } });
    return json({ status: state, providerStatus: response.status, bankLast4: bankAccount.slice(-4) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Cashfree seller setup failed.";
    return json({ error: message.includes("Cashfree request failed") ? message : "Cashfree seller setup could not be completed. Check the supplied details and try again." }, 502);
  }
});
