// Paystack's payment window (InlineJS) and the "confirming your payment" step shared by every way a payment can end.
// Loaded on demand: nothing here is needed until someone pays. The script is Paystack's own and only
// https://js.paystack.co is allowed to supply it (see the page policy in vercel.json).
import { store } from "./store.js";
import { call, syncEntitlements } from "./entitlements.js";
import { showToast } from "./toast.js";

const SCRIPT = "https://js.paystack.co/v2/inline.js";

function loadScript() {
  if (window.PaystackPop) return Promise.resolve(window.PaystackPop);
  return new Promise((resolve, reject) => {
    const tag = document.createElement("script");
    const timer = window.setTimeout(() => reject(new Error("timeout")), 10000);
    tag.src = SCRIPT; tag.async = true;
    tag.onload = () => { window.clearTimeout(timer); window.PaystackPop ? resolve(window.PaystackPop) : reject(new Error("missing")); };
    tag.onerror = () => { window.clearTimeout(timer); tag.remove(); reject(new Error("blocked")); };
    document.head.appendChild(tag);
  });
}

// Open the payment window on top of the app. Rejects only if the window can't be shown (the caller then uses the hosted page).
export async function payWithPopup({ accessCode, reference }) {
  const PaystackPop = await loadScript();
  new PaystackPop().resumeTransaction(accessCode, {
    onSuccess: (transaction) => { confirmPayment(String(transaction?.reference || reference)); },
    onCancel: () => showToast("Payment cancelled", "default", 3000),
    onError: () => showToast("The payment didn't go through. Try again.", "error", 4500),
  });
}

// A payment has finished. With a reference the server looks the payment up itself, so Premium and coins appear without
// waiting for the webhook; then ask a few times until the account shows the purchase.
export async function confirmPayment(reference = "") {
  const before = store.getState();
  showToast("Thanks! Confirming your payment…", "default", 4000);
  if (/^sw_[A-Za-z0-9_-]{4,100}$/.test(reference)) { try { await call("/api/checkout", { method: "POST", body: { reference } }); } catch { /* the webhook will still deliver it */ } }
  for (let attempt = 0; attempt < 8; attempt++) {
    await new Promise((resolve) => window.setTimeout(resolve, attempt === 0 ? 1500 : 3000));
    await syncEntitlements();
    const now = store.getState();
    if (now.isVip !== before.isVip || now.coins !== before.coins) { showToast("Payment received. Your account is updated.", "success", 4500); return; }
  }
  showToast("Payment received. It can take a minute to show up here; pull to refresh.", "default", 6000);
}
