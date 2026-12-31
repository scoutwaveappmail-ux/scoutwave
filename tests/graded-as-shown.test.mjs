// Run with:  node tests/graded-as-shown.test.mjs
import assert from "node:assert/strict";
import { asShown } from "../api/_report.js";

const row = (h, a) => ({ prediction: { pick: "away", likelyScore: { home: 0, away: 2 } }, home_goals: h, away_goals: a, grade: { overCorrect: null, bttsCorrect: null } });
const got = (h, a) => { const g = asShown(row(h, a)).grade; return [g.overCorrect, g.bttsCorrect]; };
assert.deepEqual(got(0, 1), [true, true], "0-2 said under 2.5 and no");
assert.deepEqual(got(2, 2), [false, false]);
const bare = { grade: { overCorrect: true }, home_goals: 1, away_goals: 0 };
assert.equal(asShown(bare), bare, "no score, grade kept");
console.log("ok  accuracy grades Over/Under and BTTS from the predicted score");
