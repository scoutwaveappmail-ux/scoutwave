import assert from "node:assert/strict";
import { runAiPredict } from "../api/_jobs/aiPredict.js";
import { historyStats } from "../api/_jobs/aiStats.js";
import { firstRows } from "../server/predictions.js";

process.env.DEEPSEEK_API_KEY = "test";
const now = Date.parse("2027-01-01T00:00:00Z");
const fixtures = Array.from({ length: 137 }, (_, i) => ({ fixture: { id: i + 1, date: "2027-01-02T12:00:00Z" }, league: { id: 1, name: "L" }, teams: { home: { id: 1, name: "Home" + i }, away: { id: 2, name: "Away" + i } } }));
const saved = [];
// The stand-in skips the last match of every large batch: it must be asked again.
const out = await runAiPredict({ now, list: async () => fixtures, stored: async () => [], stats: async () => new Map(), save: async (r) => saved.push(...r),
  ask: async (batch) => new Map(batch.slice(0, batch.length > 1 ? -1 : 1).map((_, i) => [i, { home: 1.6, away: 1.0, note: "n" }])) });
assert.equal(out.uncovered, 0);
assert.equal(new Set(saved.map((r) => r.fixture_id)).size, 137);
assert.equal(saved[0].prediction.pick, "home");
const [shown] = firstRows([{ fixture_id: 1, model: "poisson-v2", made_at: "2027-01-01" }, { fixture_id: 1, model: "deepseek-v1", made_at: "2027-01-02" }]);
assert.equal(shown.model, "deepseek-v1");
console.log("ok  DeepSeek: all 137 listed matches predicted, and its pick is the one shown");

const match = (date, home, away, hg, ag) => ({ date: Date.parse(date), home, away, hg, ag });
const past = historyStats(fixtures[0], [match("2026-12-01", 1, 2, 3, 0), match("2026-12-10", 2, 1, 1, 1), match("2027-03-01", 1, 2, 0, 9)]);
assert.equal(past.h2hGames, 2); // the later result is not counted
assert.equal(past.scoredHome, 2);

// A pick made without statistics is redone once they exist.
let sent;
const redo = await runAiPredict({ now, list: async () => fixtures.slice(0, 1), stored: async () => [{ fixture_id: 1, inputs: {} }], save: async () => {},
  stats: async () => new Map([[1, { send: { results: past }, card: null }]]),
  ask: async (batch) => { sent = batch[0].stats.send; return new Map([[0, { home: 2, away: 1 }]]); } });
assert.equal(redo.updated, 1);
assert.equal(redo.withStats, 1);
assert.equal(sent.results.h2hGames, 2);
console.log("ok  DeepSeek is sent the statistics, and picks made without them are redone");
