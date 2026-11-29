// Paystack webhook: grants Premium / coins when a payment succeeds, takes them back on a full refund.
// In Paystack > Settings > API Keys & Webhooks set the (live and test) webhook URL to
//   https://<your-domain>/api/paystack-webhook
// It receives every event; this handler uses  charge.success  and  refund.processed  and ignores the rest.
//
// Safe against repeats: each Paystack reference is recorded once (payment_events), so a retried or
// duplicated delivery never grants twice. The payment is also looked up on Paystack before anything is granted.
import { HttpError } from "./_admin.js";
import { fulfil, refund, verifyTransaction, verifyWebhook } from "./_paystack.js";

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

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  try {
    const event = verifyWebhook(await readRaw(req), req.headers);
    let result = "ignored";
    if (event.event === "charge.success") {
      // Re-check with Paystack itself: the signature proves who sent this, the lookup proves what happened.
      const tx = await verifyTransaction(String(event.data?.reference || ""));
      result = (await fulfil(tx)).result;
    } else if (event.event === "refund.processed") {
      const data = event.data || {};
      result = await refund(String(data.transaction_reference || data.transaction?.reference || ""), data.amount);
    }
    return res.status(200).json({ ok: true, result });
  } catch (error) {
    if (error instanceof HttpError) {
      // 4xx tells Paystack the request itself was wrong; 5xx makes it retry later.
      // A reference that isn't ours (wrong prefix) is not an error worth retrying: acknowledge it.
      if (error.status === 400 && /reference/i.test(error.message)) return res.status(200).json({ ok: true, result: "ignored: not a Scoutwave payment" });
      return res.status(error.status >= 500 ? 500 : error.status).json({ error: error.message });
    }
    console.error("paystack webhook failed:", error?.message || error);
    return res.status(500).json({ error: "Something went wrong." });
  }
}
