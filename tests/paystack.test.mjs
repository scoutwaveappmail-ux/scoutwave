// Run with:  node tests/paystack.test.mjs   (no network)
import assert from "node:assert/strict";
import crypto from "node:crypto";
process.env.PAYSTACK_SECRET_KEY = "sk_test_x";
const { CATALOGUE, entryFor, verifyWebhook } = await import("../api/_paystack.js");
assert.equal(entryFor("premium:lite:1m").kobo, 445000);
assert.deepEqual(["lite", "pro", "plus"].map((id) => entryFor(`premium:${id}:1y`).kobo), [4840000, 12100000, 19300000]);
assert.equal(entryFor("premium:pro:1y").days, 365);
assert.equal(entryFor("premium:plus:1w").days, 7);
assert.equal(entryFor("toString"), null);
assert.equal(Object.keys(CATALOGUE).length, 13);
assert.equal(entryFor("coins:300").kobo, 2100000);
const body = '{"event":"charge.success"}';
const sig = crypto.createHmac("sha512", "sk_test_x").update(body).digest("hex");
assert.equal(verifyWebhook(body, { "x-paystack-signature": sig }).event, "charge.success");
assert.throws(() => verifyWebhook(body + " ", { "x-paystack-signature": sig }));
assert.throws(() => verifyWebhook(body, {}));
console.log("ok  paystack prices and webhook signature\n\n1 tests passed");
