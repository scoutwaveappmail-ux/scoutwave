import test from "node:test";
import assert from "node:assert/strict";
import { predictFromHistory } from "../src/predictions/model-v4.js";
import { pool, reweightMatrix, probsOf } from "../src/predictions/blend.js";
import { parseFullTimeTips } from "../src/predictions/external.js";
import { blendRow, sourceWeights } from "../api/_jobs/blend.js";
import { firstRows } from "../server/predictions.js";
import { alignScore } from "../src/predictions/metrics.js";

const DAY = 86400000, NOW = Date.parse("2027-01-01T00:00:00Z");
// Team 1 is strong, team 8 weak; two seasons of round robins.
const history = [];
for (let r = 0, n = 0; r < 8; r++) for (let h = 1; h <= 8; h++) for (let a = 1; a <= 8; a++) {
  if (h !== a) history.push({ date: NOW - (700 - (n++ % 690)) * DAY, home: h, away: a, hg: a > h ? 2 : 1, ag: h > a ? 2 : 0 });
}
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);

test("ratings-v4 favours the stronger side and never learns from the future", () => {
  const p = predictFromHistory({ homeId: 1, awayId: 8, history, now: NOW });
  assert.equal(p.pick, "home");
  near(p.exact.home + p.exact.draw + p.exact.away, 1);
  assert.ok(p.drivers.homeScoring > 0);
  const future = { date: NOW + DAY, home: 8, away: 1, hg: 9, ag: 0 };
  assert.deepEqual(predictFromHistory({ homeId: 1, awayId: 8, history: [...history, future], now: NOW }).exact, p.exact);
});

test("ratings-v4 stays quiet without earlier seasons", () => {
  assert.equal(predictFromHistory({ homeId: 1, awayId: 8, history: history.filter((m) => NOW - m.date < 200 * DAY), now: NOW }), null);
});

test("reweighting hits the 1X2 target exactly and over 2.5 closely", () => {
  const { matrix } = predictFromHistory({ homeId: 1, awayId: 8, history, now: NOW });
  const out = probsOf(reweightMatrix(matrix, { home: 0.3, draw: 0.3, away: 0.4 }, 0.55));
  near(out.home, 0.3); near(out.draw, 0.3); near(out.away, 0.4); near(out.over25, 0.55, 0.002);
  assert.equal(pool([{ probs: { home: 1 }, weight: 0 }]), null);
});

test("full-time tips: lines and JSON, bad entries reported", () => {
  const line = parseFullTimeTips("source,date,home,away\nsitea,2027-01-03,Arsenal,Chelsea,50,26,24,55,2-1|1-0");
  assert.deepEqual(line.tips[0].scores, ["2-1", "1-0"]);
  near(line.tips[0].markets.home, 0.5);
  const json = parseFullTimeTips('[{"source":"siteb","date":"2027-01-03","home":"A","away":"B","p1":90,"px":90,"p2":1}]');
  assert.equal(json.tips.length, 0);
  assert.equal(json.problems.length, 1);
});

test("blend moves toward the market, and needs something to blend", () => {
  const p = predictFromHistory({ homeId: 1, awayId: 8, history, now: NOW });
  const base = { fixture_id: 7, model: "ratings-v4", probs: p.exact, matrix: p.matrix, prediction: { xg: p.xg }, kickoff: "2027-01-03T15:00:00Z" };
  assert.equal(blendRow(base, []), null);
  const row = blendRow(base, [{ source: "market", probs: { home: 0.2, draw: 0.25, away: 0.55 } }]);
  assert.equal(row.model, "blend-v1");
  assert.equal(row.prediction.pick, "away");
  assert.ok(row.probs.away > p.exact.away && row.probs.away < 0.55);
});

test("a source that does worse than the model loses its weight", () => {
  const list = (model, theirs) => Array.from({ length: 100 }, () => ({ model, theirs }));
  const w = sourceWeights({ bad: list(1, 1.1), good: list(1, 0.98), fresh: [] });
  assert.equal(w.bad, 0); assert.ok(w.good > 0.1); assert.equal(w.fresh, 0.05);
});

test("serving and score switches are off unless set", () => {
  const at = "2027-01-02T05:00:00Z";
  const rows = [{ fixture_id: 1, model: "poisson-v2", made_at: at }, { fixture_id: 1, model: "blend-v1", made_at: "2027-01-02T09:00:00Z" }];
  assert.equal(firstRows(rows)[0].model, "poisson-v2");
  assert.equal(firstRows(rows, NaN, { model: "blend-v1", since: Date.parse(at) })[0].model, "blend-v1");
  const prediction = { pick: "home", likelyScore: { home: 2, away: 1 }, over25: 60, btts: 60 };
  const matrix = [[0.05, 0.05, 0.05], [0.4, 0.1, 0.05], [0.1, 0.15, 0.05]];
  assert.deepEqual(alignScore(prediction, matrix, "2027-01-03", 0).likelyScore, { home: 1, away: 0 });
  assert.deepEqual(alignScore(prediction, matrix, "2027-01-03", NaN).likelyScore, { home: 2, away: 1 });
});
