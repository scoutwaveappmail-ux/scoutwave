import assert from "node:assert/strict";
import { sameMatch } from "../src/predictions/sameMatch.js";
const stored = [{ id: 9, kickoff: "2027-01-01T15:00:00Z", home: { name: "Arsenal FC" }, away: { name: "Leeds" } }];
const fx = (home, away) => ({ fixture: { date: "2027-01-01T15:00:00+00:00" }, teams: { home: { name: home }, away: { name: away } } });
assert.equal(sameMatch(fx("Arsenal", "Leeds United"), stored).id, 9);
assert.equal(sameMatch(fx("Arsenal U19", "Leeds"), stored), null);
assert.equal(sameMatch(fx("Leeds", "Arsenal"), stored), null);
console.log("ok  a prediction is found across providers' ids");
