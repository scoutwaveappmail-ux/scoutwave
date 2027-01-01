// Run with:  node tests/markets.test.mjs
import assert from "node:assert/strict";
import { scoreMatrix } from "../src/predictions/model.js";
import { extraMarkets, marketsFromMatrix, marksFor, fitsScore } from "../src/predictions/metrics.js";
import { MARKETS, marketView, marketHit } from "../src/predictions/markets.js";
import { candidatesFor, BET_TYPES } from "../src/predictions/slip.js";
let passed = 0; const test = (name, fn) => { fn(); passed++; console.log("ok  " + name); };

const matrix = scoreMatrix(1.8, 0.9, 1.05);
const prediction = { markets: marketsFromMatrix(matrix), extra: extraMarkets(matrix, { home: 1.8, away: 0.9 }) };
const near = (a, b, slack = 2) => assert.ok(Math.abs(a - b) <= slack, `${a} is not close to ${b}`);
const sum = (o) => Object.values(o).reduce((s, v) => s + v, 0);

test("half time and HT/FT add up to 100, and HT/FT agrees with the full-time chances", () => {
  const { ht, htft } = prediction.extra;
  near(sum(ht), 100, 1); near(sum(htft), 100, 4);
  for (const [k, full] of [["1", "home"], ["X", "draw"], ["2", "away"]]) near(htft["1/" + k] + htft["X/" + k] + htft["2/" + k], prediction.markets[full] * 100);
});
test("handicap takes one goal from the favourite, whichever side that is", () => {
  assert.equal(prediction.extra.handicap.line, -1);
  const other = extraMarkets(scoreMatrix(0.8, 2), { home: 0.8, away: 2 });
  assert.equal(other.handicap.line, 1);
});
test("every market with a model shows options and picks the likeliest; corners and cards show none without statistics", () => {
  for (const { id, none } of MARKETS.slice(1)) {
    const view = marketView(prediction, id);
    if (none) { assert.equal(view, null, id); continue; }
    assert.equal(view.options.find((o) => o.key === view.pick).prob, Math.max(...view.options.map((o) => o.prob)), id);
  }
  assert.equal(marketView({ extra: null }, "ht"), null);
});
test("a finished match is marked from the 90-minute and half-time scores", () => {
  const fx = { score: { halftime: { home: 0, away: 1 }, fulltime: { home: 2, away: 1 } }, goals: {} };
  assert.equal(marketHit("ou25", "over", fx), true);
  assert.equal(marketHit("btts", "no", fx), false);
  assert.equal(marketHit("dc", "X2", fx), false);
  assert.equal(marketHit("ht", "2", fx), true);
  assert.equal(marketHit("htft", "2/1", fx), true);
  assert.equal(marketHit("hcp", "X", fx, -1), true);
  assert.equal(marketHit("ht", "1", { score: {}, goals: { home: 1, away: 0 } }), null, "no half-time score, no verdict");
});
test("no pick contradicts the predicted score", () => {
  const p = { ...prediction, over25: 58, btts: 55, likelyScore: { home: 0, away: 2 } };
  assert.equal(marketView(p, "ou25").pick, "under");
  assert.equal(marketView(p, "btts").pick, "no");
  assert.equal(marketView(p, "dc").pick.includes("2"), true);
  assert.notEqual(marketView(p, "ht").pick, "1");
  assert.deepEqual(marksFor({ ...p, pick: "away" }, 0, 2).map((m) => m.label), ["Result", "Score", "Under 2.5", "BTTS no"]);
  const picks = candidatesFor({ ...p, probs: { home: 20, draw: 25, away: 55 } }, { fixture: { id: 1 }, teams: {} }, BET_TYPES.map((t) => t.id));
  assert.ok(picks.length && picks.every((c) => fitsScore(c.type, c.pick, p.likelyScore)));
});
console.log(`\n${passed} tests passed`);
