import assert from "node:assert/strict";
import { tableFromResults } from "../api/_backupPredict.js";
import { marksFor } from "../src/predictions/metrics.js";

const t = tableFromResults([{ at: 1, home: { id: 1, name: "A" }, away: { id: 2, name: "B" }, h: 2, a: 1 }]);
assert.equal(t[0].home.goals.for, 2);
assert.equal(t[1].form, "L");
const marks = marksFor({ pick: "home", likelyScore: { home: 2, away: 1 }, over25: 40, btts: 60, safe: { market: "over15" } }, 2, 1);
assert.deepEqual(marks.map((m) => m.hit), [true, true, false, true, true]);
console.log("ok  backup table and hit/miss marks");

const { explainNothing } = await import("../api/_predict.js");
assert.match(explainNothing({ predicted: 0, fixtures: 3, already: 3 }).why, /already recorded/);
assert.equal(explainNothing({ predicted: 0, fixtures: 3, already: 3 }).failed, false);
assert.match(explainNothing({ predicted: 0, fixtures: 2, backup: { thin: 2, daysRead: 1, already: 0 } }).why, /too few recent results/);
console.log("ok  a run that records nothing says why");
