import assert from "node:assert/strict";
const { validateConfig, DEFAULT_CONFIG } = await import("../api/_admin.js");

assert.throws(() => validateConfig({ ...DEFAULT_CONFIG, tipCost: "" }), /tip unlock cost/);
assert.throws(() => validateConfig({ ...DEFAULT_CONFIG, fxPrices: { fire: "" } }), /fire theme price/);
assert.equal(validateConfig({ ...DEFAULT_CONFIG, tipCost: 0 }).tipCost, 0);
console.log("ok  an emptied price is refused, a real zero is kept");

process.env.SUPABASE_SERVICE_ROLE_KEY = "k";
const offsets = [];
globalThis.fetch = async (url) => {
  const offset = Number(new URL(url).searchParams.get("offset"));
  offsets.push(offset);
  return new Response(JSON.stringify(Array.from({ length: offset < 2000 ? 1000 : 5 }, (_, i) => offset + i)));
};
const { allRows } = await import("../api/_insights.js");
assert.equal((await allRows("/rest/v1/x?select=*")).length, 2005);
assert.deepEqual(offsets, [0, 1000, 2000]);
console.log("ok  long lists are read page by page");
