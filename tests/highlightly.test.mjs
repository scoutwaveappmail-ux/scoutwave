import assert from "node:assert/strict";
import { mapHighlightlyFixture, highlightlyServes, highlightlyClips, resetHighlightly, HIGHLIGHTLY_ID_BASE } from "../api/_highlightly.js";

let passed = 0;
const test = async (name, fn) => { resetHighlightly(); await fn(); passed++; console.log("ok  " + name); };
const row = (id, description, score) => ({ id, date: "2026-12-13T15:00:00.000Z", homeTeam: { id: 1, name: "Arsenal" }, awayTeam: { id: 2, name: "Chelsea" }, league: { id: 3, name: "Premier League", season: 2026 }, country: { name: "England" }, state: { description, clock: 20, score: { current: score } } });
process.env.HIGHLIGHTLY_API_KEY = "k";
let answer;
const seen = [];
globalThis.fetch = async (url, init) => { seen.push({ url: String(url), init }); return { ok: true, status: 200, headers: { get: () => null }, json: async () => answer }; };

await test("a match is read in API-Football's shape, in its own id range", () => {
  const fx = mapHighlightlyFixture(row(5, "Finished", "3 - 1"));
  assert.equal(fx.fixture.id, HIGHLIGHTLY_ID_BASE + 5);
  assert.deepEqual(fx.goals, { home: 3, away: 1 });
  assert.equal(fx.fixture.status.short, "FT");
  assert.equal(fx.teams.home.winner, true);
  assert.equal(mapHighlightlyFixture({ id: 1 }), null);
});
await test("the live list keeps only matches in play, and sends the key", async () => {
  answer = { data: [row(1, "First half", "1 - 0"), row(2, "Finished", "0 - 0")], pagination: { totalCount: 2 } };
  const out = await highlightlyServes("fixtures", new URLSearchParams({ live: "all" }));
  assert.ok(out.body.length && out.body.every((fx) => fx.fixture.status.short === "1H"));
  assert.equal(seen.at(-1).init.headers["x-rapidapi-key"], "k");
  assert.equal(await highlightlyServes("standings", new URLSearchParams()), null);
});
await test("clips: only the right opponent and https links, then cached", async () => {
  const match = { awayTeam: { name: "Chelsea FC" } };
  answer = { data: [{ title: "a", url: "https://x.test/1", match }, { title: "b", url: "javascript:alert(1)", match }, { title: "c", url: "https://x.test/2", match: { awayTeam: { name: "Leeds" } } }] };
  const before = seen.length;
  assert.deepEqual((await highlightlyClips("2026-12-13", "Arsenal", "Chelsea")).map((c) => c.title), ["a"]);
  await highlightlyClips("2026-12-13", "Arsenal", "Chelsea");
  assert.equal(seen.length, before + 1);
});
console.log(`\n${passed} tests passed`);
