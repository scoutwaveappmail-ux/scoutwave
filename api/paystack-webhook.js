// Paystack webhook: grants Premium when a payment succeeds and takes it back on a
// full refund. Set the Webhook URL in Paystack to  https://<your-domain>/api/paystack-webhook
//
// Safe against repeats: each payment reference is recorded once (payment_events),
// so a retried or duplicated delivery never grants twice.
import { HttpError, sb } from "./_admin.js";
import { isUuid, grantPurchase, reversePurchase } from "./_account.js";
import { entryFor, verifyTransaction, verifyWebhook } from "./_paystack.js";
import { q } from "./_query.js";

// The signature covers the exact bytes Paystack sent, so the body must not be parsed first.
export const config = { api: { bodyParser: false } };

async function readRaw(req) {
  if (typeof req.body === "string") return req.body;
  if (Buffer.isBuffer(req.body)) return req.body.toString("utf8");
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1_000_000) throw new HttpError(413, "Body too large.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function handlePaid(data) {
  if (!data?.reference) return "ignored: no reference";
  const tx = await verifyTransaction(data.reference);
  if (tx.status !== "success") return "ignored: not paid";
  let meta = tx.metadata;
  if (typeof meta === "string") { try { meta = JSON.parse(meta); } catch { meta = null; } }
  const item = String(meta?.item || "");
  const entry = entryFor(item);
  if (!entry) return "ignored: not a Scoutwave item";
  const userId = String(meta?.user_id || "");
  if (!isUuid(userId)) { console.error("paystack payment without a usable user:", tx.reference); return "ignored: no user"; }
  // requested_amount is what we asked for; amount can be higher if the customer pays the fees.
  if (tx.currency !== "NGN" || !(Number(tx.requested_amount ?? tx.amount) >= entry.kobo)) {
    console.error("paystack payment with the wrong amount:", tx.reference);
    return "ignored: wrong amount";
  }
  const order = { id: tx.reference };

  // Claim the order first. If it already exists this is a repeat delivery.
  const claimed = await sb("/rest/v1/payment_events?on_conflict=order_id", {
    method: "POST",
    headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
    body: { order_id: order.id, user_id: userId, product_id: item, item, grant_days: entry.days, grant_coins: entry.coins },
  });
  if (!Array.isArray(claimed) || !claimed[0]) return "already processed";
  try {
    await grantPurchase(userId, { days: entry.days, coins: entry.coins, reason: `purchase:${order.id}` });
  } catch (error) {
    // Release the claim so Paystack's retry can try again.
    await sb(`/rest/v1/payment_events?order_id=eq.${q.text(order.id)}`, { method: "DELETE", headers: { Prefer: "return=minimal" } }).catch(() => {});
    throw error;
  }
  return `granted ${item}`;
}

async function handleRefunded(refund) {
  const reference = refund?.transaction_reference;
  if (!reference) return "ignored: no reference";
  const tx = await verifyTransaction(reference);
  if (tx.status !== "reversed" && !(Number(refund.amount) >= Number(tx.amount))) {
    console.error("paystack partial refund, adjust by hand:", reference);
    return "ignored: partial refund";
  }
  const order = { id: reference };
  const rows = await sb(`/rest/v1/payment_events?order_id=eq.${q.text(order.id)}&select=*&limit=1`);
  const event = Array.isArray(rows) ? rows[0] : null;
  if (!event) return "ignored: unknown order";
  if (event.refunded_at) return "already refunded";
  const done = await sb(`/rest/v1/payment_events?order_id=eq.${q.text(order.id)}&refunded_at=is.null`, {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: { refunded_at: new Date().toISOString() },
  });
  if (!Array.isArray(done) || !done[0]) return "already refunded";
  try {
    await reversePurchase(event.user_id, { days: event.grant_days, coins: event.grant_coins, reason: `refund:${order.id}` });
  } catch (error) {
    // Un-mark the refund so Paystack's retry takes the purchase back.
    await sb(`/rest/v1/payment_events?order_id=eq.${q.text(order.id)}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: { refunded_at: null } }).catch(() => {});
    throw error;
  }
  return `reversed ${event.item}`;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  try {
    const event = verifyWebhook(await readRaw(req), req.headers);
    let result = "ignored";
    if (event.event === "charge.success") result = await handlePaid(event.data);
    else if (event.event === "refund.processed") result = await handleRefunded(event.data);
    return res.status(200).json({ ok: true, result });
  } catch (error) {
    if (error instanceof HttpError) {
      // 4xx tells Paystack the request itself was wrong; 5xx makes it retry later.
      return res.status(error.status >= 500 ? 500 : error.status).json({ error: error.message });
    }
    console.error("paystack webhook failed:", error?.message || error);
    return res.status(500).json({ error: "Something went wrong." });
  }
}
