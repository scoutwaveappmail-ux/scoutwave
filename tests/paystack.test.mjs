// Run with:  node tests/paystack.test.mjs
// Paystack payments: prices are the server's, webhooks must be signed, a payment is granted exactly once,
// and nobody can confirm, replay or under-pay their way into Premium.
import assert from "node:assert/strict";
import crypto from "node:crypto";

const SECRET = "sk_test_unit";
const UID = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
Object.assign(process.env, {
  SUPABASE_SERVICE_ROLE_KEY: "svc", SUPABASE_URL: "https://db.test",
  PAYSTACK_SECRET_KEY: SECRET, PAYSTACK_CURRENCY: "NGN",
  PAYSTACK_PRICES: JSON.stringify({ "premium:1m": 15000, "premium:12m": 95000.5, "coins:50": 6000 }),
  SITE_URL: "https://app.test",
});
delete process.env.POLAR_ACCESS_TOKEN; delete process.env.PAYMENT_PROVIDER;

let passed = 0; const test = async (name, fn) => { await fn(); passed++; console.log("ok  " + name); };

// ---- a tiny in-memory stand-in for Supabase (PostgREST) and Paystack -----------------------------------------
const db = { payment_events: new Map(), entitlements: new Map(), ledger: [] };
const paystackTx = new Map();      // reference -> what Paystack would answer to /transaction/verify
const calls = [];
const ent = (id) => { if (!db.entitlements.has(id)) db.entitlements.set(id, { user_id: id, is_vip: false, vip_until: null, coins: 8, unlocked_themes: [], unlocked_tips: [], version: 0 }); return db.entitlements.get(id); };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
globalThis.fetch = async (url, opts = {}) => {
  url = String(url); const method = opts.method || "GET"; const body = opts.body ? JSON.parse(opts.body) : undefined;
  calls.push({ url, method, body, headers: opts.headers });
  if (url.startsWith("https://api.paystack.co/transaction/initialize")) {
    paystackTx.set(body.reference, { reference: body.reference, status: "abandoned", amount: body.amount, requested_amount: body.amount, currency: body.currency, metadata: body.metadata });
    return json({ status: true, data: { authorization_url: "https://checkout.paystack.com/abc", access_code: "abc123def456", reference: body.reference } });
  }
  if (url.startsWith("https://api.paystack.co/transaction/verify/")) {
    const tx = paystackTx.get(decodeURIComponent(url.split("/verify/")[1]));
    return tx ? json({ status: true, data: tx }) : json({ status: false, message: "Transaction reference not found" }, 404);
  }
  if (url.startsWith("https://db.test/auth/v1/user")) {
    const token = opts.headers.Authorization.replace("Bearer ", "");
    return json({ id: token === "tok-a" ? UID : OTHER, email: token === "tok-a" ? "a@test.dev" : "b@test.dev" });
  }
  if (url.startsWith("https://db.test/rest/v1/app_config")) return json([]);
  const u = new URL(url); const table = u.pathname.split("/").pop();
  if (table === "payment_events") {
    if (method === "POST") { if (db.payment_events.has(body.order_id)) return json([]); db.payment_events.set(body.order_id, { ...body, refunded_at: null }); return json([db.payment_events.get(body.order_id)]); }
    const ref = decodeURIComponent((u.search.match(/order_id=eq\.([^&]+)/) || [])[1] || "");
    if (method === "GET") return json(db.payment_events.has(ref) ? [db.payment_events.get(ref)] : []);
    if (method === "DELETE") { db.payment_events.delete(ref); return json(null, 204); }
    if (method === "PATCH") { const e = db.payment_events.get(ref); if (!e || e.refunded_at) return json([]); Object.assign(e, body); return json([e]); }
  }
  if (table === "entitlements") {
    const id = (u.search.match(/user_id=eq\.([^&]+)/) || [])[1];
    if (method === "GET") return json([ent(id)]);
    if (method === "PATCH") { const row = ent(id); if (String(row.version) !== (u.search.match(/version=eq\.(\d+)/) || [])[1]) return json([]); Object.assign(row, body); return json([row]); }
  }
  if (table === "coin_ledger") { db.ledger.push(body); return json(null, 201); }
  throw new Error("unexpected request: " + method + " " + url);
};

const P = await import("../api/_paystack.js");
const webhook = (await import("../api/paystack-webhook.js")).default;
const checkout = (await import("../server/checkout.js")).default;

const run = async (handler, { method = "POST", body, headers = {}, query = {} } = {}) => {
  const out = { headers: {} };
  const res = { setHeader(k, v) { out.headers[k] = v; }, status(c) { out.code = c; return this; }, json(b) { out.body = b; return this; } };
  await handler({ method, body, headers: { host: "app.test", ...headers }, query }, res);
  return out;
};
const sign = (raw) => crypto.createHmac("sha512", SECRET).update(raw).digest("hex");
const deliver = (event, headersFor = sign) => { const raw = JSON.stringify(event); return run(webhook, { body: raw, headers: { "x-paystack-signature": headersFor(raw) } }); };
const init0 = () => calls.filter((c) => c.url.endsWith("/transaction/initialize")).pop();
const pay = (reference, over = {}) => paystackTx.set(reference, { reference, status: "success", amount: 1500000, requested_amount: 1500000, currency: "NGN", metadata: { user_id: UID, item: "premium:1m" }, ...over });
const flags = { serverEntitlements: true };
// the admin config is read from the database; make the "accounts" flag on
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => String(url).includes("/rest/v1/app_config") ? json([{ key: "main", value: { flags } }]) : realFetch(url, opts);

await test("prices are the server's: minor units, from PAYSTACK_PRICES, none guessed for other currencies", () => {
  assert.equal(P.priceMinor("premium:1m"), 1500000);
  assert.equal(P.priceMinor("premium:12m"), 9500050);
  assert.equal(P.priceMinor("coins:10"), null, "no price set and the currency isn't USD: unavailable, not converted");
  assert.equal(P.priceMinor("coins:999"), null);
  assert.equal(P.priceMinor("__proto__"), null);
  assert.equal(P.priceMinor("premium:1m", "USD"), 1500000, "an explicit price applies in whatever currency is set");
  assert.equal(P.priceMinor("coins:10", "USD"), 99, "USD falls back to the app's own prices");
  assert.equal(P.priceMinor("premium:1m", "EUR"), null);
});
await test("display prices are formatted without stray decimals", () => {
  assert.match(P.displayPrice("premium:1m"), /15,000$/);
  assert.match(P.displayPrice("premium:12m"), /95,000\.50$/);
  assert.equal(P.displayPrice("coins:10"), null);
});
await test("the provider is Paystack when its key is set, Polar when only Polar is, and PAYMENT_PROVIDER can force it", () => {
  assert.equal(P.paymentProvider(), "paystack");
  process.env.POLAR_ACCESS_TOKEN = "polar"; process.env.PAYMENT_PROVIDER = "polar"; assert.equal(P.paymentProvider(), "polar");
  delete process.env.PAYMENT_PROVIDER; assert.equal(P.paymentProvider(), "paystack");
  const key = process.env.PAYSTACK_SECRET_KEY; delete process.env.PAYSTACK_SECRET_KEY; assert.equal(P.paymentProvider(), "polar");
  delete process.env.POLAR_ACCESS_TOKEN; assert.equal(P.paymentProvider(), null);
  process.env.PAYSTACK_SECRET_KEY = key;
});
await test("GET /api/checkout shows the prices to display and nothing secret", async () => {
  const r = await run(checkout, { method: "GET" });
  assert.equal(r.code, 200); assert.equal(r.body.provider, "paystack"); assert.equal(r.body.currency, "NGN");
  assert.ok(r.body.prices["premium:1m"]); assert.ok(!("coins:10" in r.body.prices));
  assert.ok(!JSON.stringify(r.body).includes(SECRET));
});

await test("webhook: rejects a missing, malformed, wrong or tampered signature", async () => {
  const event = { event: "charge.success", data: { reference: "sw_x" } }; const raw = JSON.stringify(event);
  assert.equal((await run(webhook, { body: raw })).code, 400);
  assert.equal((await run(webhook, { body: raw, headers: { "x-paystack-signature": "abc" } })).code, 400);
  assert.equal((await run(webhook, { body: raw, headers: { "x-paystack-signature": "0".repeat(128) } })).code, 401);
  assert.equal((await run(webhook, { body: raw + " ", headers: { "x-paystack-signature": sign(raw) } })).code, 401, "body changed after signing");
  const wrongKey = crypto.createHmac("sha512", "sk_test_other").update(raw).digest("hex");
  assert.equal((await run(webhook, { body: raw, headers: { "x-paystack-signature": wrongKey } })).code, 401);
  assert.equal((await run(webhook, { method: "GET" })).code, 405);
});
await test("starting a payment: the server sets amount, currency and reference; the browser's price is ignored", async () => {
  const r = await run(checkout, { body: { item: "premium:1m", amount: 1, price: 1, currency: "USD" }, headers: { authorization: "Bearer tok-a" } });
  assert.equal(r.code, 200); assert.equal(r.body.url, "https://checkout.paystack.com/abc");
  assert.equal(r.body.accessCode, "abc123def456", "the app opens this in the payment window"); assert.equal(r.body.reference, init0().body.reference);
  const init = calls.filter((c) => c.url.endsWith("/transaction/initialize")).pop();
  assert.equal(init.body.amount, 1500000); assert.equal(init.body.currency, "NGN"); assert.equal(init.body.email, "a@test.dev");
  assert.match(init.body.reference, /^sw_[0-9a-f]{32}$/); assert.deepEqual(init.body.metadata, { user_id: UID, item: "premium:1m" });
  assert.equal(init.body.callback_url, "https://app.test/premium?checkout=success");
  assert.equal(init.headers.Authorization, "Bearer " + SECRET);
  const coins = await run(checkout, { body: { item: "coins:50" }, headers: { authorization: "Bearer tok-a" } });
  assert.equal(calls.filter((c) => c.url.endsWith("/transaction/initialize")).pop().body.callback_url, "https://app.test/coins?checkout=success");
  assert.equal(coins.code, 200);
});
await test("starting a payment: signed-out, unknown or unpriced items and missing email are refused", async () => {
  assert.equal((await run(checkout, { body: { item: "premium:1m" } })).code, 401);
  assert.equal((await run(checkout, { body: { item: "coins:10" }, headers: { authorization: "Bearer tok-a" } })).code, 400, "no price set");
  assert.equal((await run(checkout, { body: { item: "premium:99y" }, headers: { authorization: "Bearer tok-a" } })).code, 400);
  assert.equal((await run(checkout, { method: "PUT" })).code, 405);
  await assert.rejects(P.initializeTransaction({ item: "premium:1m", userId: UID, email: "", callbackUrl: "https://app.test/premium" }), /email/i);
});

await test("a paid order grants Premium once, however many times it is delivered", async () => {
  pay("sw_paid1");
  const event = { event: "charge.success", data: { reference: "sw_paid1" } };
  const first = await deliver(event); assert.equal(first.code, 200); assert.equal(first.body.result, "granted premium:1m");
  const row = ent(UID); assert.equal(row.is_vip, true);
  const days = (new Date(row.vip_until) - Date.now()) / 86400000; assert.ok(days > 29.9 && days <= 30.01, String(days));
  const again = await deliver(event); assert.equal(again.body.result, "already processed");
  assert.equal(Math.round((new Date(ent(UID).vip_until) - new Date(row.vip_until)) / 1000), 0, "no extra days");
});
await test("coins are added and recorded in the ledger as purchase:<reference>", async () => {
  pay("sw_coins1", { amount: 600000, requested_amount: 600000, metadata: { user_id: OTHER, item: "coins:50" } });
  const r = await deliver({ event: "charge.success", data: { reference: "sw_coins1" } });
  assert.equal(r.body.result, "granted coins:50"); assert.equal(ent(OTHER).coins, 58);
  assert.deepEqual(db.ledger.filter((l) => l.user_id === OTHER).pop(), { user_id: OTHER, delta: 50, reason: "purchase:sw_coins1", balance_after: 58, actor: "paystack" });
});
await test("under-payment, wrong currency, failed, foreign and unknown payments are never granted", async () => {
  const before = JSON.stringify([...db.entitlements.entries()]);
  pay("sw_low", { amount: 1500, requested_amount: 1500 });                                 // paid ₦15, price ₦15,000
  pay("sw_usd", { currency: "USD", amount: 1500000, requested_amount: 1500000 });
  pay("sw_failed", { status: "failed" });
  pay("sw_item", { metadata: { user_id: UID, item: "premium:forever" } });
  pay("sw_nouser", { metadata: { user_id: "1&user_id=neq.0", item: "premium:1m" } });
  pay("sw_disc", { amount: 1500000, requested_amount: 100 });                              // requested amount differs from our price
  pay("other_shop_1");                                                                     // not started by this app
  for (const reference of ["sw_low", "sw_usd", "sw_failed", "sw_item", "sw_nouser", "sw_disc"]) {
    const r = await deliver({ event: "charge.success", data: { reference } });
    assert.equal(r.code, 200, reference); assert.match(r.body.result, /^ignored/, reference);
  }
  assert.match((await deliver({ event: "charge.success", data: { reference: "other_shop_1" } })).body.result, /^ignored/);
  assert.match((await deliver({ event: "charge.success", data: {} })).body.result, /^ignored/);
  assert.equal(JSON.stringify([...db.entitlements.entries()]), before);
  assert.ok(![...db.payment_events.keys()].some((k) => ["sw_low", "sw_usd", "sw_failed", "sw_item", "sw_nouser", "sw_disc"].includes(k)));
});
await test("the webhook's own claim is not trusted: the payment is looked up with Paystack first", async () => {
  // a signed event claims success for a reference Paystack says is only abandoned
  paystackTx.set("sw_lie", { reference: "sw_lie", status: "abandoned", amount: 1500000, requested_amount: 1500000, currency: "NGN", metadata: { user_id: UID, item: "premium:1m" } });
  const before = ent(UID).vip_until;
  const r = await deliver({ event: "charge.success", data: { reference: "sw_lie", status: "success", amount: 1500000, metadata: { user_id: UID, item: "premium:1m" } } });
  assert.match(r.body.result, /^ignored/); assert.equal(ent(UID).vip_until, before);
});
await test("a failed grant releases the claim so Paystack's retry can succeed", async () => {
  pay("sw_retry", { metadata: { user_id: "33333333-3333-4333-8333-333333333333", item: "premium:1m" } });
  const realMutate = db.entitlements; let fail = true;
  const original = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => { if (fail && String(url).includes("/rest/v1/entitlements") && opts.method === "PATCH") return json({ message: "boom" }, 500); return original(url, opts); };
  const first = await deliver({ event: "charge.success", data: { reference: "sw_retry" } });
  assert.equal(first.code, 500); assert.ok(!db.payment_events.has("sw_retry"));
  fail = false;
  const second = await deliver({ event: "charge.success", data: { reference: "sw_retry" } });
  assert.equal(second.body.result, "granted premium:1m"); globalThis.fetch = original; void realMutate;
});

await test("back from checkout: the buyer can confirm their own payment, nobody else's", async () => {
  pay("sw_return1", { amount: 600000, requested_amount: 600000, metadata: { user_id: UID, item: "coins:50" } });
  const coinsBefore = ent(UID).coins;
  const stranger = await run(checkout, { body: { reference: "sw_return1" }, headers: { authorization: "Bearer tok-b" } });
  assert.equal(stranger.code, 403); assert.equal(ent(UID).coins, coinsBefore);
  const mine = await run(checkout, { body: { reference: "sw_return1" }, headers: { authorization: "Bearer tok-a" } });
  assert.equal(mine.code, 200); assert.equal(mine.body.status, "paid"); assert.equal(ent(UID).coins, coinsBefore + 50);
  const webhookLater = await deliver({ event: "charge.success", data: { reference: "sw_return1" } });
  assert.equal(webhookLater.body.result, "already processed"); assert.equal(ent(UID).coins, coinsBefore + 50, "webhook and return page never grant twice");
  assert.equal((await run(checkout, { body: { reference: "nope" }, headers: { authorization: "Bearer tok-a" } })).code, 400);
  assert.equal((await run(checkout, { body: { reference: "sw_missing" }, headers: { authorization: "Bearer tok-a" } })).code, 404);
  paystackTx.set("sw_wait", { reference: "sw_wait", status: "abandoned", metadata: { user_id: UID, item: "coins:50" }, amount: 600000, currency: "NGN" });
  assert.equal((await run(checkout, { body: { reference: "sw_wait" }, headers: { authorization: "Bearer tok-a" } })).body.status, "abandoned");
});

await test("a full refund takes the purchase back once; a partial refund is left for a human", async () => {
  const coins = ent(UID).coins;
  const partial = await deliver({ event: "refund.processed", data: { transaction_reference: "sw_return1", amount: "100", status: "processed" } });
  assert.equal(partial.body.result, "ignored: partial refund"); assert.equal(ent(UID).coins, coins);
  const full = await deliver({ event: "refund.processed", data: { transaction_reference: "sw_return1", amount: 600000, status: "processed" } });
  assert.equal(full.body.result, "reversed coins:50"); assert.equal(ent(UID).coins, coins - 50);
  assert.equal((await deliver({ event: "refund.processed", data: { transaction: { reference: "sw_return1" }, amount: 600000 } })).body.result, "already refunded");
  assert.equal(ent(UID).coins, coins - 50);
  assert.match((await deliver({ event: "refund.processed", data: { transaction_reference: "sw_nope" } })).body.result, /^ignored/);
  assert.match((await deliver({ event: "refund.processed", data: { transaction_reference: "someone_else" } })).body.result, /^ignored/);
});
await test("events that aren't about payments are acknowledged and ignored", async () => {
  const r = await deliver({ event: "transfer.success", data: {} }); assert.equal(r.code, 200); assert.equal(r.body.result, "ignored");
});
await test("an unsupported currency switches checkout off instead of charging in the wrong one", async () => {
  process.env.PAYSTACK_CURRENCY = "EUR";
  assert.equal((await run(checkout, { body: { item: "premium:1m" }, headers: { authorization: "Bearer tok-a" } })).code, 503);
  process.env.PAYSTACK_CURRENCY = "NGN";
});

console.log(`\n${passed} tests passed`);
