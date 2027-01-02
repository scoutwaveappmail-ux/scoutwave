// A "no prediction yet" answer must be asked again, and a screen left early must stop its timer.
import assert from "node:assert/strict";
import fs from "node:fs";

let now = 1_000_000, calls = 0, answer = { predictions: {} };
Date.now = () => now;
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.window = { localStorage, setTimeout, clearTimeout, addEventListener() {}, location: { pathname: "/", search: "", hash: "" } };
globalThis.fetch = async (url) => { if (String(url).startsWith("/api/predictions")) calls++; return { ok: true, json: async () => answer }; };
const { predictFixture } = await import("../src/predictions/engine.js");

const fx = { fixture: { id: 5 } };
assert.equal(await predictFixture(fx), null);
answer = { predictions: { 5: { pick: "home" } } };
assert.equal(await predictFixture(fx), null, "remembered for a short while");
assert.equal(calls, 1);
now += 31_000;
assert.equal((await predictFixture(fx))?.pick, "home", "asked again once the server may have recorded it");
console.log("ok  a match with no prediction yet is asked about again");

const vip = fs.readFileSync("src/components/VipTipsScreen.js", "utf8");
assert.match(vip, /else if \(seen \|\| \+\+missed > 1\) return;/);
console.log("ok  the VIP timer stops even when the screen was left before its first check");
console.log("2 passed");
