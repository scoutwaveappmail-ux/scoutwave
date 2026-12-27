import assert from "node:assert/strict";
import { tableFromResults } from "../api/_backupPredict.js";
import { marksFor } from "../src/predictions/metrics.js";

const t = tableFromResults([{ at: 1, home: { id: 1, name: "A" }, away: { id: 2, name: "B" }, h: 2, a: 1 }]);
assert.equal(t[0].home.goals.for, 2);
assert.equal(t[1].form, "L");
const marks = marksFor({ pick: "home", likelyScore: { home: 2, away: 1 }, over25: 40, btts: 60, safe: { market: "over15" } }, 2, 1);
assert.deepEqual(marks.map((m) => m.hit), [true, true, false, true, true]);
console.log("ok  backup table and hit/miss marks");
