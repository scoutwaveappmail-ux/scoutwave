import assert from "node:assert/strict";
import { alignScore, outcomeOf } from "../src/predictions/metrics.js";
import { scoreMatrix } from "../src/predictions/model.js";
const stored = (pick) => ({ pick, likelyScore: { home: 1, away: 1 } });
for (const [pick, h, a] of [["home", 1.6, 1.1], ["away", 1.1, 1.5], ["draw", 1.2, 1.2]]) {
  for (const s of [alignScore(stored(pick), scoreMatrix(h, a)).likelyScore, alignScore(stored(pick)).likelyScore]) assert.equal(outcomeOf(s.home, s.away), pick);
}
console.log("ok  predicted score always agrees with the pick");
