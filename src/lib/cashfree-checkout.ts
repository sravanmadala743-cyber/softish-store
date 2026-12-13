type CheckoutOptions = { paymentSessionId: string; redirectTarget: "_self" };
type CashfreeClient = { checkout(options: CheckoutOptions): Promise<unknown> };
type CashfreeConstructor = (options: { mode: "sandbox" | "production" }) => CashfreeClient;

declare global {
  interface Window { Cashfree?: CashfreeConstructor; }
}

let scriptPromise: Promise<void> | null = null;

export async function openCashfreeCheckout(environment: "sandbox" | "production", paymentSessionId: string) {
  if (!window.Cashfree) {
    if (!scriptPromise) {
      scriptPromise = new Promise<void>((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "https://sdk.cashfree.com/js/v3/cashfree.js";
        script.async = true;
        script.onload = () => resolve();
        script.onerror = () => reject(new Error("Cashfree checkout could not be loaded. Check your connection and try again."));
        document.head.append(script);
      });
    }
    await scriptPromise;
  }
  if (!window.Cashfree) throw new Error("Cashfree checkout is unavailable in this browser.");
  await window.Cashfree({ mode: environment }).checkout({ paymentSessionId, redirectTarget: "_self" });
}
