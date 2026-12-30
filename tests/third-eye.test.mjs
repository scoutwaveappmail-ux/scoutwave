import assert from "node:assert/strict";
import { thirdEye } from "../src/predictions/thirdEye.js";
const row = (id, w, gf, ga) => { const s = { played: 8, win: w, draw: 1, goals: { for: gf, against: ga } }; return { team: { id }, home: s, away: s }; };
const rows = [row(1, 6, 18, 5), row(2, 1, 5, 17)], form = { home: ["W", "W", "W"], away: ["L", "L", "D"] };
assert.equal(thirdEye({ pick: "home", homeId: 1, awayId: 2, rows, form }).verdict, "backs");
assert.equal(thirdEye({ pick: "away", homeId: 1, awayId: 2, rows, form }).verdict, "caution");
assert.equal(thirdEye({ pick: "home", homeId: 1, awayId: 2, rows: [] }), null);
console.log("ok  Third Eye backs a clear pick and warns against a contrary one");
