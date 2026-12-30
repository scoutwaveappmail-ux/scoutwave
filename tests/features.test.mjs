import assert from "node:assert/strict";
import { buildFeatures } from "../src/predictions/features.js";
const DAY = 86400000;
const games = [0, 7, 14].map((d, i) => ({ date: d * DAY, home: 1, away: 2, hg: i + 1, ag: 0 }));
const rows = buildFeatures(games);
assert.equal(rows[0].features.eloHome, 1500);
assert.equal(rows[0].features.restHome, null);
assert.ok(rows[1].features.eloHome > 1500);
// changing a later result must not change an earlier row
const changed = buildFeatures([games[0], games[1], { ...games[2], hg: 0, ag: 9 }]);
assert.deepEqual(changed[2].features, rows[2].features);
console.log("ok  features use only earlier matches");
