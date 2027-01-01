// Run with:  node tests/halves.test.mjs
import assert from "node:assert/strict";
import { scoreMatrix } from "../src/predictions/model.js";
import { extraMarkets, marketsFromMatrix } from "../src/predictions/metrics.js";
import { halfJoint, fitHalfParams, gradeHalf, halfParams, DEFAULT_HALF } from "../src/predictions/halves.js";
import { parseTips, matchTips, consensus, blend } from "../src/predictions/external.js";
import { paramsFromRows, pickParams } from "../api/_halves.js";
let passed = 0; const test = (name, fn) => { fn(); passed++; console.log("ok  " + name); };
const near = (a, b, slack = 1e-9) => assert.ok(Math.abs(a - b) <= slack, `${a} is not close to ${b}`);
const sum = (o) => Object.values(o).reduce((s, v) => s + v, 0);
const matrix = scoreMatrix(1.7, 1.1, 1.1);

test("full-time chances stay exactly those of the grid, whatever the settings", () => {
  const full = marketsFromMatrix(matrix);
  for (const params of [DEFAULT_HALF, { share: 0.41, level: 1.2 }]) {
    const { ht, htft } = halfJoint(matrix, params);
    near(sum(ht), 1); near(sum(htft), 1);
    for (const [k, side] of [["1", "home"], ["X", "draw"], ["2", "away"]]) near(htft["1/" + k] + htft["X/" + k] + htft["2/" + k], full[side], 1e-4);
    for (const k of ["1", "X", "2"]) near(htft[k + "/1"] + htft[k + "/X"] + htft[k + "/2"], ht[k]);
  }
});
test("more level raises the half-time draw; a 0-0 grid is always level", () => {
  assert.ok(halfJoint(matrix, { level: 1.2 }).ht.X > halfJoint(matrix).ht.X);
  assert.equal(halfJoint([[1]]).htft["X/X"], 1);
  assert.equal(halfJoint([[0.2]]), null);
});
test("settings are kept inside sensible limits and the output shape is unchanged", () => {
  assert.deepEqual(halfParams({ share: 0.9, level: -1 }), { share: 0.5, level: 0.8 });
  assert.deepEqual(halfParams(undefined), DEFAULT_HALF);
  const x = extraMarkets(matrix, { home: 1.7, away: 1.1 });
  assert.deepEqual(Object.keys(x).sort(), ["handicap", "ht", "htft"]);
  assert.equal(Object.keys(x.htft).length, 9);
});
test("fitting recovers a known share, shrinks small samples and ignores bad rows", () => {
  const many = Array.from({ length: 4000 }, (_, i) => ({ htHome: i % 5 < 2 ? 1 : 0, htAway: 0, home: 1, away: 0 }));
  near(fitHalfParams(many, { priorGoals: 0, fitLevel: false }).share, 0.4, 0.001);
  const few = fitHalfParams(many.slice(0, 20));
  assert.ok(few.share > 0.445 && few.share <= 0.45);
  assert.equal(fitHalfParams([{ htHome: 2, htAway: 0, home: 1, away: 0 }, { htHome: null, htAway: 0, home: 0, away: 0 }]).n, 0);
  const levelHalves = Array.from({ length: 500 }, () => ({ htHome: 0, htAway: 0, home: 2, away: 1 }));
  assert.ok(fitHalfParams(levelHalves).level > 1.1);
  assert.deepEqual(fitHalfParams([]), { share: 0.45, level: 1, n: 0 });
});
test("league settings count each match once and fall back to the overall figure", () => {
  const row = { fixture_id: 1, kickoff: "2026-12-01T15:00:00Z", league_id: 39, league_name: "Premier League", home_goals: 2, away_goals: 1, half: { score: [1, 0] } };
  const table = paramsFromRows([row, row], { seed: {} });
  assert.equal(table.leagues["39:Premier League"].n, 1);
  assert.equal(pickParams(table, { league_id: 7, league_name: "Other" }).share, Math.round(table.all.share * 1e4) / 1e4);
  assert.deepEqual(pickParams(null, row), { share: 0.45, level: 1 });
});
test("a match is graded only with a possible half-time score", () => {
  assert.equal(gradeHalf(matrix, null, null, null, 1, 0), null);
  assert.equal(gradeHalf(matrix, null, 2, 0, 1, 0), null);
  const g = gradeHalf(matrix, null, 0, 0, 1, 0);
  assert.ok(g.brier > 0 && g.rps > 0 && g.htftLogLoss > 0);
});
test("outside tips are parsed, matched to exactly one fixture and combined", () => {
  const { tips, problems } = parseTips("source,date,home,away\nsitea,2027-01-02,Arsenal,Chelsea,1,45,35,20,1/1\nsiteb,2027-01-02T15:00:00Z,Arsenal FC,Chelsea,X,,,,\nbad line");
  assert.equal(tips.length, 2); assert.equal(problems.length, 1);
  const stored = [{ fixture_id: 5, kickoff: "2027-01-02T15:00:00Z", home_name: "Arsenal", away_name: "Chelsea" }];
  assert.deepEqual(matchTips(tips, [...stored, ...stored]).matched.map((m) => m.fixture_id), [5, 5]);
  assert.equal(matchTips(tips, []).matched.length, 0);
  const c = consensus(tips.map((t) => t.markets));
  assert.equal(c.pick, null, "a tie has no pick"); assert.equal(c.agreement, 0.5); near(c.probs["1"], 0.45);
  near(blend({ 1: 0.4, X: 0.4, 2: 0.2 }, c.probs, 0.5)["1"], 0.425);
});
console.log(`\n${passed} tests passed`);
