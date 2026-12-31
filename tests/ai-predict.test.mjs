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

// Re-predict: only the chosen day, under the stored id, and a second call does not redo what is done.
const two = [fixtures[0], { ...fixtures[1], fixture: { id: 2, date: "2027-01-03T12:00:00Z" } }];
let written = [];
const base = { now, list: async () => two, stats: async () => new Map(), save: async (r) => written.push(...r), ask: async (b) => new Map(b.map((_, i) => [i, { home: 1, away: 2 }])) };
const old = { fixture_id: 900, made_at: "2026-12-30T00:00:00Z", kickoff: two[0].fixture.date, home_name: "Home0", away_name: "Away0", inputs: {} };
const again = await runAiPredict({ ...base, stored: async () => [old], range: { from: "2027-01-02" } });
assert.equal(again.predicted, 1);
assert.equal(written[0].fixture_id, 900);
written = [];
await runAiPredict({ ...base, stored: async () => [{ ...old, made_at: new Date(now).toISOString() }], range: { from: "2027-01-02" }, since: again.since });
assert.equal(written.length, 0);
assert.equal((await runAiPredict({ ...base, range: { from: "2026-12-01" } })).failed, true);
console.log("ok  DeepSeek re-predict: chosen dates only, replaces the old pick, never past days");

// Research is kept only when there were statistics to research.
import { toRow } from "../api/_jobs/aiPredict.js";
const answer = { home: 1.5, away: 1, research: ["Form point"] };
assert.deepEqual(toRow({ ...fixtures[0], stats: { send: {} } }, answer, now).prediction.research, ["Form point"]);
assert.match(toRow(fixtures[0], answer, now).prediction.research[0], /No match statistics/);
console.log("ok  DeepSeek research is saved with the pick, never made up without statistics");

// The request uses the newest model with web search, and the pages it found are kept as sources.
import { askDeepSeek } from "../api/_jobs/aiPredict.js";
const realFetch = globalThis.fetch;
let body;
globalThis.fetch = async (_url, options) => {
  body = JSON.parse(options.body);
  return { ok: true, json: async () => ({ choices: [{ message: { content: 'Here: {"predictions":[{"i":0,"home_xg":1.2,"away_xg":0.9,"research":["a"]}]}', server_tool_calls: [{ calls: [{ sources: [{ url: "https://example.com/a", title: "News" }, { url: "javascript:alert(1)" }] }] }] } }] }) };
};
const got = await askDeepSeek(fixtures.slice(0, 1), 1000);
globalThis.fetch = realFetch;
assert.equal(body.model, "deepseek-flash");
assert.equal(body.tools[0].type, "deepseek_web_search");
assert.equal(body.response_format, undefined);
assert.deepEqual(got.get(0).sources, [{ url: "https://example.com/a", title: "News" }]);
console.log("ok  DeepSeek searches the web with its newest model, and sources are kept");

import { onePerMatch } from "../server/predicted.js";
const card = { kickoff: "2027-01-02T12:00:00Z", home_name: "Home0 FC", away_name: "Away0" };
assert.deepEqual(onePerMatch([{ ...card, fixture_id: 1, model: "deepseek-v1" }, { ...card, fixture_id: 2000000001, model: "poisson-v2", home_name: "Home0" }]).map((r) => r.fixture_id), [1]);
const late = await runAiPredict({ ...base, stored: async () => [], timeLimit: 1000 });
assert.match(late.why, /used up the time/);
console.log("ok  one card per match, and running out of time is reported as such");
