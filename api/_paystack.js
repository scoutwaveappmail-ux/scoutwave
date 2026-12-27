// Paystack helpers: the price list, starting a payment, confirming it and verifying webhooks.
// The leading underscore keeps Vercel from exposing this file as a route.
//
// Prices and what they grant are decided HERE, never by the browser.
import crypto from "node:crypto";
import { env, HttpError } from "./_admin.js";
import { PLANS, COIN_PACKS } from "../src/plans.js";

// item id (what the app sends) -> price in kobo and what it grants.
export const CATALOGUE = Object.fromEntries([
  ...PLANS.flatMap((p) => [
    [`premium:${p.id}:1w`, { kobo: p.week * 100, days: 7, coins: 0 }],
    [`premium:${p.id}:1m`, { kobo: p.month * 100, days: 30, coins: 0 }],
    [`premium:${p.id}:1y`, { kobo: p.year * 100, days: 365, coins: 0 }],
  ]),
  ...COIN_PACKS.map((c) => [`coins:${c.coins}`, { kobo: c.price * 100, days: 0, coins: c.coins }]),
]);
export const entryFor = (item) => (Object.prototype.hasOwnProperty.call(CATALOGUE, item) ? CATALOGUE[item] : null);

async function paystack(path, body) {
  const key = env("PAYSTACK_SECRET_KEY");
  if (!key) throw new HttpError(503, "Payments are unavailable right now.");
  let res;
  try {
    res = await fetch("https://api.paystack.co" + path, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new HttpError(504, "The payment provider did not respond. Try again.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || data?.status !== true || !data.data) {
    console.error("paystack request failed:", res.status, String(data?.message || "").slice(0, 300));
    throw new HttpError(502, "Couldn't reach the checkout. Try again in a moment.");
  }
  return data.data;
}

export async function createCheckout({ item, userId, email, successUrl }) {
  const entry = entryFor(item);
  if (!entry) throw new HttpError(400, "That item isn't available to buy.");
  if (!email) throw new HttpError(400, "Add an email address to your account first.");
  const data = await paystack("/transaction/initialize", { email, amount: entry.kobo, currency: "NGN", callback_url: successUrl, metadata: { user_id: userId, item } });
  if (!data.authorization_url) throw new HttpError(502, "Couldn't start the checkout. Try again in a moment.");
  return data.authorization_url;
}

// Ask Paystack itself what happened to a payment.
export const verifyTransaction = (reference) => paystack("/transaction/verify/" + encodeURIComponent(reference));

// x-paystack-signature = HMAC-SHA512 of the raw body, keyed with the secret key, in hex.
export function verifyWebhook(rawBody, headers) {
  const key = env("PAYSTACK_SECRET_KEY");
  if (!key) throw new HttpError(503, "Unavailable.");
  const given = Buffer.from(String(headers["x-paystack-signature"] || ""), "hex");
  const expected = crypto.createHmac("sha512", key).update(rawBody).digest();
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) throw new HttpError(401, "Unauthorized.");
  try { return JSON.parse(rawBody); } catch { throw new HttpError(400, "Bad request."); }
}
