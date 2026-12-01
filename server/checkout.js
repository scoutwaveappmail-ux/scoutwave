// Checkout for the signed-in person. Works with Paystack or Polar, whichever is set up (see docs/PAYMENTS.md).
//
//   GET                       -> { provider, currency?, prices? }   public, shows how checkout works (prices to display)
//   POST { item }             -> { url, reference?, accessCode? }   (Paystack: open accessCode in the popup, or go to url)   item: "premium:1m" | "premium:12m" | "coins:10" | "coins:50" | "coins:120" | "coins:300"
//   POST { reference }        -> { status }    back from Paystack: confirm that payment now instead of waiting for the webhook
// POST needs  Authorization: Bearer <their Supabase access token>.
import { HttpError, readConfig } from "../api/_admin.js";
import { verifyUser } from "../api/_account.js";
import { createCheckout } from "../api/_polar.js";
import { fulfil, initializeTransaction, paymentProvider, publicInfo, verifyTransaction } from "../api/_paystack.js";
import { siteOrigin } from "../api/_site.js";

export default async function handler(req, res) {
  if (req.method === "GET") {
    // Nothing secret: the provider's name and the prices the app should show. Cached briefly at the edge.
    res.setHeader("Cache-Control", "public, max-age=0, must-revalidate");
    res.setHeader("Vercel-CDN-Cache-Control", "max-age=60, stale-while-revalidate=300");
    return res.status(200).json(publicInfo());
  }
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  try {
    const user = await verifyUser(req);
    const config = await readConfig({ fresh: true });
    if (config.flags.serverEntitlements !== true) throw new HttpError(403, "Account purchases are not switched on yet.");
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};

    // Back from the payment page: look the payment up and grant it now (the webhook may be a few seconds behind).
    if (body.reference !== undefined) {
      if (paymentProvider() !== "paystack") throw new HttpError(400, "Bad request.");
      const tx = await verifyTransaction(String(body.reference));
      const meta = typeof tx.metadata === "object" && tx.metadata ? tx.metadata : {};
      // Only the person who paid can confirm it; nobody can nudge someone else's payment.
      if (String(meta.user_id || "").toLowerCase() !== String(user.id).toLowerCase()) throw new HttpError(403, "That payment belongs to another account.");
      if (tx.status !== "success") return res.status(200).json({ status: tx.status === "abandoned" || tx.status === "failed" ? tx.status : "pending" });
      const { result } = await fulfil(tx);
      return res.status(200).json({ status: /^(granted|already processed)/.test(result) ? "paid" : "unrecognised" });
    }

    const item = String(body.item || "");
    const page = item.startsWith("coins:") ? "coins" : "premium";
    const provider = paymentProvider();
    if (provider === "paystack") {
      // Paystack adds ?trxref=...&reference=... to the return address itself.
      const { url, reference, accessCode } = await initializeTransaction({ item, userId: user.id, email: user.email, callbackUrl: `${siteOrigin(req)}/${page}?checkout=success` });
      return res.status(200).json({ url, reference, accessCode });
    }
    const url = await createCheckout({
      item,
      userId: user.id,
      email: user.email,
      successUrl: `${siteOrigin(req)}/${page}?checkout=success&checkout_id={CHECKOUT_ID}`,
    });
    return res.status(200).json({ url });
  } catch (error) {
    if (error instanceof HttpError) return res.status(error.status).json({ error: error.message });
    if (error instanceof SyntaxError) return res.status(400).json({ error: "Bad request" });
    console.error("checkout failed:", error?.message || error);
    return res.status(500).json({ error: "Something went wrong." });
  }
}
