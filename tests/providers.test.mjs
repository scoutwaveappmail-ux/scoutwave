import assert from "node:assert/strict";
import { validateConfig, DEFAULT_CONFIG } from "../api/_admin.js";
import { providerOrder } from "../api/_providers.js";
import { mapKickoffFixture, resetKickoff, KICKOFF_ID_BASE } from "../api/_kickoff.js";
import { resetBreaker } from "../api/_breaker.js";
import handler from "../api/football.js";
import configHandler from "../server/config.js";

let passed = 0;
const test = async (name, fn) => { await fn(); passed++; console.log("ok  " + name); };
const row = { id: "fx_1", date: "2026-12-12T15:00:00.000Z", status: { short: "1H", elapsed: 12 }, league: { id: "lg_1", name: "Premier League", season: 2026 }, home: { id: "tm_1", name: "Arsenal" }, away: { id: "tm_2", name: "Chelsea" }, score: { home: 1, away: 0 } };
const call = async (h, query) => {
  const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  await h({ method: "GET", query }, res);
  return res;
};

await test("settings default to all on, and are validated", () => {
  assert.deepEqual(validateConfig({}).providers, DEFAULT_CONFIG.providers);
  assert.deepEqual(validateConfig({ providers: { goal: false, primary: "x" } }).providers, { apifootball: true, goal: false, kickoff: true, highlightly: true, primary: "auto" });
});
await test("order follows the primary and skips what is off", () => {
  assert.deepEqual(providerOrder({ primary: "auto" }), ["apifootball", "goal", "kickoff", "highlightly"]);
  assert.deepEqual(providerOrder({ primary: "kickoff", apifootball: false }), ["kickoff", "goal", "highlightly"]);
});
await test("a KickoffAPI match is read in API-Football's shape", () => {
  const fx = mapKickoffFixture(row);
  assert.ok(fx.fixture.id >= KICKOFF_ID_BASE);
  assert.deepEqual(fx.goals, { home: 1, away: 0 });
  assert.equal(fx.teams.home.winner, true);
  assert.equal(mapKickoffFixture({ id: "fx_2" }), null);
});

// End to end with a fake database and provider.
let providers = {};
const asked = [];
globalThis.fetch = async (url) => {
  const u = String(url);
  const reply = (body) => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => body, text: async () => JSON.stringify(body) });
  if (u.includes("app_config")) return reply([{ value: { providers } }]);
  if (u.includes("kickoffapi.com")) { asked.push("kickoff"); return reply({ data: [row] }); }
  if (u.includes("api-sports")) asked.push("apifootball");
  return reply([]);
};
process.env.SUPABASE_SERVICE_ROLE_KEY = "test";
process.env.SCOUTWAVE_FOOTBALL_API_KEY = "a";
process.env.KICKOFF_API_KEY = "k";
const realNow = Date.now;
let skew = 0;
Date.now = () => realNow() + skew;
const use = (next) => { providers = next; skew += 60_000; asked.length = 0; resetKickoff(); resetBreaker(); };

await test("with API-Football off, KickoffAPI answers and API-Football is not asked", async () => {
  use({ apifootball: false });
  const res = await call(handler, { endpoint: "fixtures", live: "all" });
  assert.equal(res.code, 200);
  assert.equal(res.headers["X-Data-Source"], "kickoff");
  assert.deepEqual(asked, ["kickoff"]);
  assert.equal((await call(handler, { endpoint: "standings", league: "39", season: "2026" })).code, 503);
});
await test("with every source off, nothing is called", async () => {
  use({ apifootball: false, goal: false, kickoff: false, highlightly: false });
  assert.equal((await call(handler, { endpoint: "fixtures", live: "all" })).code, 503);
  assert.deepEqual(asked, []);
});
await test("the public config does not name the providers", async () => {
  assert.equal((await call(configHandler, {})).body.providers, undefined);
});
Date.now = realNow;
console.log(`\n${passed} tests passed`);
