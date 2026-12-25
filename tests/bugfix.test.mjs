import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");
assert.ok(!/[^.\w]q\.word\(status\)/.test(read("api/mingt.js")), "admin message filter uses the imported name");
assert.ok(!read("api/_push.js").includes("toSave.push({ ...r,"), "push state rows share the same columns");
assert.ok(read("api/paystack-webhook.js").includes("refunded_at: null"), "a failed refund can be retried");
console.log("3 bug-fix checks passed");

// A starred backup-source match must not blank the other starred matches.
globalThis.window = { setTimeout, clearTimeout };
const asked = [];
globalThis.fetch = async (url) => { asked.push(String(url)); return { ok: true, status: 200, json: async () => [{ fixture: { id: 1001, date: new Date().toISOString(), status: { short: "NS" } } }] }; };
const { getFixturesByIds } = await import("../src/api/footballApi.js");
const rows = await getFixturesByIds([1001, 7_000_000_005]);
assert.equal(rows[0]?.fixture.id, 1001);
assert.ok(asked.length === 1 && !asked[0].includes("7000000005"), "the backup id is not sent to API-Football");
console.log("favourites check passed");
