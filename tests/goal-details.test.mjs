import assert from "node:assert/strict";
import { mapLineups, mapEvents } from "../api/_goalMap.js";
import { arrangeRows } from "../src/utils/lineup.js";

const xi = Array.from({ length: 11 }, (_, i) => ({ lineupPlayer: "P" + (i + 1), lineupNumber: String(i + 1), lineupPosition: String(i + 1), playerId: "abc" + i })).reverse();
const sides = mapLineups({ home: { startingLineups: xi, substitutes: [], coach: [{ lineupPlayer: "Boss" }] }, away: { startingLineups: [] }, homeFormation: "4-2-3-1" });
assert.equal(sides.length, 1);
assert.equal(sides[0].coach.name, "Boss");
const rows = arrangeRows(sides[0].startXI, sides[0].formation);
assert.deepEqual(rows.map((r) => r.length), [1, 4, 2, 3, 1]);
assert.equal(rows[0][0].name, "P1");
const events = mapEvents([{ time: "90+2", awayScorer: "B" }], [{ time: "12", homeFault: "A", card: "red card" }]);
assert.deepEqual(events.map((e) => [e.side, e.detail, e.time.elapsed, e.time.extra]), [["home", "Red Card", 12, null], ["away", "Normal Goal", 90, 2]]);
console.log("ok  GOAL lineups and events are read into the app's shapes\n\n1 tests passed");
