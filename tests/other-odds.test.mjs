import assert from "node:assert/strict";
process.env.HIGHLIGHTLY_API_KEY = process.env.GOAL_API_KEY = process.env.KICKOFF_API_KEY = "test";
const { highlightlyDetail, HIGHLIGHTLY_ID_BASE: BASE } = await import("../api/_highlightly.js");
const { goalDetail } = await import("../api/_goalapi.js");
const { kickoffOdds, mapKickoffFixture } = await import("../api/_kickoff.js");
const reply = (body) => async () => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => body });
const price = (body) => body[0].bookmakers[0].bets[0].values.map((v) => v.odd).join();
const values = [{ value: "Home", odd: 2.1 }, { value: "Draw", odd: 3.4 }, { value: "Away", odd: 3 }];

globalThis.fetch = reply({ data: [{ matchId: 5, odds: [{ bookmakerName: "B", market: "Full Time Result", values }] }] });
assert.equal(price((await highlightlyDetail("odds", BASE + 5)).body), "2.1,3.4,3");
globalThis.fetch = reply({ success: true, data: [{ bookmaker: "10Bet", odd1: "2.1", oddX: "3.6", odd2: "2.88" }] });
assert.equal(price((await goalDetail("odds", "abc123")).body), "2.1,3.6,2.88");
globalThis.fetch = reply({ data: [{ bookmaker: { id: 0, name: "Kickoff Fair Model" }, betType: { name: "Match Winner" }, values }, { bookmaker: { id: 8, name: "Bet365" }, betType: { name: "Match Winner" }, values }] });
const ko = (await kickoffOdds("fx_99Xy")).body;
assert.equal(ko[0].bookmakers.length, 1);
assert.equal(price(ko), "2.1,3.4,3");
assert.equal(mapKickoffFixture({ id: "fx_1", date: "2026-12-29T12:00:00Z", home: { name: "A" }, away: { name: "B" } }).fixture.koId, "fx_1");
console.log("ok  GOAL, KickoffAPI and Highlightly odds come back in the app's shape");
