import assert from "node:assert/strict";
import { matchTypes } from "../src/predictions/matchType.js";
const fx = { teams: { home: { name: "A" }, away: { name: "B" } } };
assert.deepEqual(matchTypes({ over25: 65, probs: { home: 62, draw: 20, away: 18 } }, fx), ["High scoring", "Strong favourite: A"]);
assert.deepEqual(matchTypes({ over25: 35, probs: { home: 26, draw: 24, away: 50 } }, fx), ["Low scoring", "Likely winner: B", "Upset chance: A 26%"]);
assert.deepEqual(matchTypes({}, fx), []);
console.log("ok  match type labels");
