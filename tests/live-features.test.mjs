// Run with:  node tests/live-features.test.mjs   (which side scored, own-club goals, the confetti burst, when to poll)
import assert from "node:assert/strict";
let passed = 0; const test = async (name, fn) => { await fn(); passed++; console.log("ok  " + name); };

const memory = {};
globalThis.localStorage = { getItem: (k) => memory[k] ?? null, setItem: (k, v) => { memory[k] = String(v); }, removeItem: (k) => { delete memory[k]; } };
globalThis.sessionStorage = globalThis.localStorage;
globalThis.window = { addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }), localStorage, location: { hash: "" } };
globalThis.document = { documentElement: { dataset: {}, style: {} }, hidden: false, addEventListener() {} };

const { detectEvents, resetLiveAlerts } = await import("../src/liveAlerts.js");
const { CLUBS } = await import("../src/clubs.js");
const { pollDue } = await import("../src/liveWatch.js");

const chelsea = CLUBS.find((c) => c.id === "chelsea"); // teamId 49
const fx = (id, status, gh, ga, home = 49, away = 33, extra = {}) => ({ fixture: { id, status: { short: status, elapsed: 34, ...extra }, date: new Date(1e12).toISOString(), timestamp: 1000 + id }, goals: { home: gh, away: ga }, teams: { home: { id: home, name: "H" + home, logo: "l" }, away: { id: away, name: "A" + away, logo: "l" } } });

await test("a goal says which side scored; the first sighting never alerts", () => {
  resetLiveAlerts();
  assert.equal(detectEvents([fx(1, "1H", 0, 0)]).length, 0);
  const home = detectEvents([fx(1, "1H", 1, 0)]); assert.equal(home[0].type, "goal"); assert.equal(home[0].side, "home");
  const away = detectEvents([fx(1, "1H", 1, 1)]); assert.equal(away[0].side, "away");
  const both = detectEvents([fx(1, "2H", 2, 2)]); assert.equal(both[0].side, "both");
  assert.equal(detectEvents([fx(1, "2H", 2, 2)]).length, 0);
});

await test("polling: first look always, then only when something is live or about to start, else every 5 minutes", () => {
  const now = Date.parse("2026-11-14T15:00:00Z");
  const at = (min, status) => { const f = fx(1, status, 0, 0); f.fixture.date = new Date(now + min * 60000).toISOString(); return f; };
  assert.equal(pollDue(new Map(), now, 0), true);
  assert.equal(pollDue(new Map([[1, at(-30, "2H")]]), now, now - 1000), true, "live");
  assert.equal(pollDue(new Map([[1, at(10, "NS")]]), now, now - 1000), true, "kicks off within 15 minutes");
  assert.equal(pollDue(new Map([[1, at(180, "NS")]]), now, now - 1000), false, "hours away");
  assert.equal(pollDue(new Map([[1, at(-300, "FT")]]), now, now - 1000), false, "finished");
  assert.equal(pollDue(new Map([[1, at(180, "NS")]]), now, now - 6 * 60000), true, "a periodic check");
});
console.log("\n" + passed + " tests passed");
