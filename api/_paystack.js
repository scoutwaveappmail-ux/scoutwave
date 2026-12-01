// Paystack (paystack.com) helpers: prices, starting a payment, confirming it, verifying webhooks and
// granting what was bought. The leading underscore keeps Vercel from exposing this file as a route.
//
// Unlike Polar, Paystack has no "products": the server sends the amount with every payment. So the price
// AND the reward are both decided HERE, from the item id, never from anything the browser sends. A payment
// is only honoured after Paystack itself confirms it (signed webhook, or a direct lookup by reference) and
// the amount paid matches the server's own price for that item.
import crypto from "node:crypto";
import { env, HttpError, sb } from "./_admin.js";
import { isUuid, grantPurchase, reversePurchase } from "./_account.js";
import { CATALOGUE, polarConfigured } from "./_polar.js";
import { q } from "./_query.js";

const API = "https://api.paystack.co";
const REFERENCE_PREFIX = "sw_"; // every payment this app starts; anything else on the account is ignored
const ACTOR = "paystack";

// Currencies Paystack can charge. Amounts are always sent in the smallest unit (kobo, pesewas, cents...).
export const CURRENCIES = ["NGN", "GHS", "ZAR", "KES", "USD"];

// What the app charges when the currency is USD (the same prices the app shows). For any other currency the
// prices come from PAYSTACK_PRICES, so nothing is ever converted from a guessed exchange rate.
const USD_PRICES = { "premium:1m": 9, "premium:12m": 59, "coins:10": 0.99, "coins:50": 3.99, "coins:120": 7.99, "coins:300": 14.99 };

export const paystackConfigured = () => !!env("PAYSTACK_SECRET_KEY");
export const currency = () => (env("PAYSTACK_CURRENCY") || "NGN").toUpperCase();

// "paystack" | "polar" | null. PAYMENT_PROVIDER forces one; otherwise Paystack wins when its key is set.
export function paymentProvider() {
  const forced = env("PAYMENT_PROVIDER").toLowerCase();
  if (forced === "paystack") return paystackConfigured() ? "paystack" : null;
  if (forced === "polar") return polarConfigured() ? "polar" : null;
  if (paystackConfigured()) return "paystack";
  if (polarConfigured()) return "polar";
  return null;
}

function priceTable() {
  const raw = env("PAYSTACK_PRICES");
  if (!raw) return {};
  try { const parsed = JSON.parse(raw); return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {}; } catch { return {}; }
}

// Price of an item in the smallest currency unit, or null when no price is set for it.
export function priceMinor(item, cur = currency()) {
  if (!Object.prototype.hasOwnProperty.call(CATALOGUE, item) || !CURRENCIES.includes(cur)) return null;
  let major = Number(priceTable()[item]);
  if (!(Number.isFinite(major) && major > 0)) major = cur === "USD" ? USD_PRICES[item] : NaN;
  if (!(Number.isFinite(major) && major > 0 && major <= 10_000_000)) return null;
  return Math.round(major * 100);
}

// "₦15,000" / "GH₵60" / "$9": what the app shows next to a pack. Whole amounts have no decimals.
export function displayPrice(item, cur = currency()) {
  const minor = priceMinor(item, cur);
  if (minor === null) return null;
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency: cur, minimumFractionDigits: minor % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 }).format(minor / 100);
  } catch { return `${cur} ${(minor / 100).toFixed(2)}`; }
}

// Public, non-secret description of how checkout works right now (shown by GET /api/checkout).
export function publicInfo() {
  const provider = paymentProvider();
  if (provider !== "paystack") return { provider };
  const prices = {};
  for (const item of Object.keys(CATALOGUE)) { const shown = displayPrice(item); if (shown) prices[item] = shown; }
  return { provider, currency: currency(), prices };
}

async function paystack(path, { method = "GET", body } = {}) {
  let res;
  try {
    res = await fetch(API + path, {
      method,
      headers: { Authorization: `Bearer ${env("PAYSTACK_SECRET_KEY")}`, "Content-Type": "application/json", Accept: "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new HttpError(504, "The payment provider did not respond. Try again.");
  }
  const data = await res.json().catch(() => null);
  return { res, data };
}

// Start a payment. Resolves with { url, reference, accessCode }: open accessCode in the in-page popup (Paystack's
// InlineJS), or send the person to url if the popup can't load.
export async function initializeTransaction({ item, userId, email, callbackUrl }) {
  if (!paystackConfigured()) throw new HttpError(503, "Payments are unavailable right now.");
  if (!CURRENCIES.includes(currency())) { console.error("paystack: unsupported PAYSTACK_CURRENCY", currency()); throw new HttpError(503, "Payments are unavailable right now."); }
  const amount = priceMinor(item);
  if (amount === null) throw new HttpError(400, "That item isn't available to buy.");
  if (!email) throw new HttpError(400, "Add an email address to your account to pay.");
  const reference = REFERENCE_PREFIX + crypto.randomUUID().replace(/-/g, "");
  const { res, data } = await paystack("/transaction/initialize", {
    method: "POST",
    body: { email, amount, currency: currency(), reference, callback_url: callbackUrl, metadata: { user_id: userId, item } },
  });
  const url = data?.data?.authorization_url;
  if (!res.ok || !data?.status || typeof url !== "string" || !/^https:\/\//.test(url)) {
    console.error("paystack initialize failed:", res.status, JSON.stringify(data)?.slice(0, 500));
    throw new HttpError(502, "Couldn't start the checkout. Try again in a moment.");
  }
  const code = String(data.data.access_code || "");
  return { url, reference, accessCode: /^[A-Za-z0-9]{6,64}$/.test(code) ? code : null };
}

// Ask Paystack what really happened to a payment. Never trust the browser's word for it.
export async function verifyTransaction(reference) {
  if (!paystackConfigured()) throw new HttpError(503, "Payments are unavailable right now.");
  if (typeof reference !== "string" || !reference.startsWith(REFERENCE_PREFIX) || !/^[A-Za-z0-9_-]{4,100}$/.test(reference)) throw new HttpError(400, "Bad payment reference.");
  const { res, data } = await paystack(`/transaction/verify/${encodeURIComponent(reference)}`);
  if (res.status === 404) throw new HttpError(404, "We couldn't find that payment.");
  if (!res.ok || !data?.status || !data.data) {
    console.error("paystack verify failed:", res.status, JSON.stringify(data)?.slice(0, 500));
    throw new HttpError(502, "Couldn't confirm the payment yet. Try again in a moment.");
  }
  return data.data;
}

// ---------------------------------------------------------------------------
// Webhook signature: HMAC-SHA512 (hex) of the raw body, keyed with the secret key, in x-paystack-signature.
// ---------------------------------------------------------------------------
export function verifyWebhook(rawBody, headers) {
  const secret = env("PAYSTACK_SECRET_KEY");
  if (!secret) throw new HttpError(503, "Unavailable.");
  const given = String(headers["x-paystack-signature"] || "").trim().toLowerCase();
  if (!/^[0-9a-f]{128}$/.test(given)) throw new HttpError(400, "Bad request.");
  const expected = crypto.createHmac("sha512", secret).update(rawBody, "utf8").digest();
  const supplied = Buffer.from(given, "hex");
  if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) throw new HttpError(401, "Unauthorized.");
  try { return JSON.parse(rawBody); } catch { throw new HttpError(400, "Bad request."); }
}

// ---------------------------------------------------------------------------
// Turning a confirmed payment into Premium / coins
// ---------------------------------------------------------------------------
const metadataOf = (tx) => {
  let m = tx?.metadata;
  if (typeof m === "string") { try { m = JSON.parse(m); } catch { m = null; } }
  return m && typeof m === "object" ? m : {};
};

// Is this transaction a paid-in-full order from this app? -> { userId, item, entry } or { skip: "why" }.
export function judge(tx) {
  if (!tx || typeof tx !== "object") return { skip: "ignored: no transaction" };
  const reference = String(tx.reference || "");
  if (!reference.startsWith(REFERENCE_PREFIX)) return { skip: "ignored: not a Scoutwave payment" };
  if (tx.status !== "success") return { skip: "ignored: not paid" };
  const meta = metadataOf(tx);
  const item = String(meta.item || "");
  if (!Object.prototype.hasOwnProperty.call(CATALOGUE, item)) return { skip: "ignored: unknown item" };
  const userId = String(meta.user_id || "");
  if (!isUuid(userId)) return { skip: "ignored: no user" };
  const expected = priceMinor(item);
  if (expected === null) return { skip: "ignored: no price set" };
  const paid = Number(tx.amount);
  const requested = tx.requested_amount === undefined || tx.requested_amount === null ? expected : Number(tx.requested_amount);
  if (String(tx.currency || "").toUpperCase() !== currency() || !Number.isFinite(paid) || paid < expected || requested !== expected) {
    console.error("paystack payment does not match the price:", reference, item, tx.amount, tx.currency, "expected", expected, currency());
    return { skip: "ignored: amount or currency does not match" };
  }
  return { userId: userId.toLowerCase(), item, entry: CATALOGUE[item] };
}

// Grant what was bought, once. Safe to call any number of times for the same payment (webhook retries, the
// webhook and the return page racing each other): each reference is claimed in payment_events first.
export async function fulfil(tx) {
  const verdict = judge(tx);
  if (verdict.skip) return { result: verdict.skip, granted: false };
  const { userId, item, entry } = verdict;
  const claimed = await sb("/rest/v1/payment_events?on_conflict=order_id", {
    method: "POST",
    headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
    body: { order_id: tx.reference, user_id: userId, product_id: `paystack:${item}`, item, grant_days: entry.days, grant_coins: entry.coins },
  });
  if (!Array.isArray(claimed) || !claimed[0]) return { result: "already processed", granted: false, userId };
  try {
    await grantPurchase(userId, { days: entry.days, coins: entry.coins, reason: `purchase:${tx.reference}` }, ACTOR);
  } catch (error) {
    // Release the claim so a retry can try again.
    await sb(`/rest/v1/payment_events?order_id=eq.${q.text(tx.reference)}`, { method: "DELETE", headers: { Prefer: "return=minimal" } }).catch(() => {});
    throw error;
  }
  return { result: `granted ${item}`, granted: true, userId };
}

// A refund takes the purchase back. Partial refunds are left alone (the amount is smaller than the price): adjust
// those by hand in the admin dashboard.
export async function refund(reference, refundedMinor) {
  if (!reference || !String(reference).startsWith(REFERENCE_PREFIX)) return "ignored: not a Scoutwave payment";
  const rows = await sb(`/rest/v1/payment_events?order_id=eq.${q.text(reference)}&select=*&limit=1`);
  const event = Array.isArray(rows) ? rows[0] : null;
  if (!event) return "ignored: unknown order";
  if (event.refunded_at) return "already refunded";
  const price = priceMinor(event.item);
  const amount = Number(refundedMinor);
  if (price !== null && Number.isFinite(amount) && amount > 0 && amount < price) {
    console.error("paystack partial refund not reversed automatically:", reference, amount, "of", price);
    return "ignored: partial refund";
  }
  const done = await sb(`/rest/v1/payment_events?order_id=eq.${q.text(reference)}&refunded_at=is.null`, {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: { refunded_at: new Date().toISOString() },
  });
  if (!Array.isArray(done) || !done[0]) return "already refunded";
  await reversePurchase(event.user_id, { days: event.grant_days, coins: event.grant_coins, reason: `refund:${reference}` }, ACTOR);
  return `reversed ${event.item}`;
}
