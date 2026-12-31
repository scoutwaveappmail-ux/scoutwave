import test from "node:test";
import assert from "node:assert/strict";
import { classify, selectTips, scoreHitRates, RULES } from "../src/predictions/select.js";

const grid = [[0.1, 0.05], [0.35, 0.5]];
const safe = (prob) => ({ pick: "home", confidence: "high", safe: { market: "1x", prob } });

test("tiers, the daily cap and hit rates", () => {
  assert.equal(classify(safe(86), [[0.1]]).tier, "banker");
  assert.equal(classify(safe(81), [[0.1]]).tier, "safe");
  assert.equal(classify(safe(70), [[0.1]]), null);
  assert.equal(classify(safe(90), [[0.1]]).market, "1x");
  assert.equal(classify({ ...safe(90), confidence: "low" }, grid), null);
  const rows = Array.from({ length: 10 }, (_, i) => ({ fixture_id: i, prediction: safe(90), matrix: [[0.1]] }));
  assert.equal(selectTips(rows).length, RULES.maxPerDay);
  assert.deepEqual(scoreHitRates([{ matrix: grid, home: 1, away: 0 }]), { n: 1, exact: 0, top2: 1, top3: 1 });
});
