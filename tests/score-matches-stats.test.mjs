import assert from "node:assert/strict";
import { alignScore } from "../src/predictions/metrics.js";
import { scoreMatrix } from "../src/predictions/model.js";
const p = { pick: "home", likelyScore: { home: 1, away: 0 }, over25: 38, btts: 43, xg: { home: 1.4, away: 0.8 } };
const m = scoreMatrix(1.4, 0.8);
assert.deepEqual(alignScore(p, m, "2026-12-31T15:00:00Z").likelyScore, { home: 2, away: 0 });
assert.deepEqual(alignScore(p, m, "2026-12-29T15:00:00Z").likelyScore, { home: 1, away: 0 });
console.log("ok  score matches the goal figures from 31 Dec 2026, older matches unchanged");
