import assert from "node:assert/strict";
process.env.SUPABASE_URL = "https://db.test"; process.env.SUPABASE_SERVICE_ROLE_KEY = "k".repeat(40); process.env.SCOUTWAVE_FOOTBALL_API_KEY = "f";
const now = Date.parse("2027-01-10T00:00:00Z"), day = 86400000;
const stats = (id, c) => ({ team: { id }, statistics: [{ type: "Corner Kicks", value: c }, { type: "Yellow Cards", value: 2 }, { type: "Red Cards", value: null }] });
const played = Array.from({ length: 6 }, (_, i) => ({ fixture: { id: 100 + i, date: new Date(now - (i + 5) * day).toISOString() }, teams: { home: { id: 1 }, away: { id: 2 } }, goals: { home: 1, away: 0 } }));
const row = { fixture_id: 7, model: (await import("../src/predictions/model.js")).MODEL_VERSION, league_id: 3, season: 2026, home_id: 1, away_id: 2, prediction: { pick: "home" }, inputs: {} };
const patches = [], cache = {};
const reply = (body) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url), body = init.body && JSON.parse(init.body);
  if (u.pathname === "/status") return reply({ response: { requests: { current: 0, limit_day: 7500 }, subscription: { plan: "Pro" } } });
  if (u.host === "db.test") {
    if (u.pathname.endsWith("/predictions") && init.method === "PATCH") { patches.push(body); return reply([]); }
    if (u.pathname.endsWith("/predictions")) return reply([row]);
    if (u.pathname.endsWith("/api_cache")) { if (body) cache[body[0].key] = body[0]; const key = u.searchParams.get("key")?.slice(3).replace(/^"|"$/g, ""); return reply(cache[key] ? [cache[key]] : []); }
    return reply([]);
  }
  const ids = u.searchParams.get("ids");
  return reply({ response: ids ? played.map((f) => ({ ...f, statistics: [stats(1, 6), stats(2, 4)] })) : played });
};
const { runTallies } = await import("../api/_jobs/tallies.js");
const { marketView } = await import("../src/predictions/markets.js");
const { shownPrediction } = await import("../server/predictions.js");
const summary = await runTallies({ now });
assert.equal(summary.updated, 1);
const saved = patches[0].prediction;
assert.equal(saved.pick, "home");
assert.equal(saved.corners.expected, 10);
assert.equal(saved.cards.expected, 4);
const shown = shownPrediction({ ...row, prediction: saved, kickoff: new Date(now).toISOString() });
assert.equal(marketView(shown, "corners").options[0].label, "Over 9.5");
assert.equal(marketView(shown, "cards").options.length, 2);
assert.equal(marketView({}, "corners"), null);
console.log("ok  corners and cards appear once statistics exist");
