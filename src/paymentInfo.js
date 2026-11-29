// How checkout works right now: which provider takes the payment and, when it charges in a local currency, the
// prices to show. Public and cheap; asked once. Loaded on demand (it isn't needed for the first screen); the
// Premium and Coins screens redraw when the answer arrives.
import { store } from "./store.js";

let loaded = false;
export async function loadPaymentInfo() {
  if (loaded) return;
  loaded = true;
  try {
    const res = await fetch("/api/checkout", { cache: "no-store" });
    if (!res.ok) { loaded = false; return; }
    const data = await res.json();
    const prices = {};
    for (const [item, shown] of Object.entries(data?.prices && typeof data.prices === "object" ? data.prices : {})) {
      if (/^(premium:(1m|12m)|coins:\d{1,4})$/.test(item) && typeof shown === "string" && shown.length <= 24) prices[item] = shown;
    }
    store.setState({ paymentInfo: { provider: data?.provider === "paystack" ? "Paystack" : data?.provider === "polar" ? "Polar" : "", prices } });
  } catch { loaded = false; /* offline: the screens keep their default prices */ }
}
