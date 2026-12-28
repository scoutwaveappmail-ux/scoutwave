import assert from "node:assert/strict";
import { sameLeague } from "../api/_sameLeague.js";

const map = (name, country) => sameLeague({ league: { id: 7_000_000_001, name, country } }).league.id;
assert.equal(map("Premier League", "England"), 39);
assert.equal(map("LaLiga", "Spain"), 140);
assert.equal(map("UEFA Champions League", "Europe"), 2);
assert.equal(map("Premier League", "Ghana"), 7_000_000_001);
assert.equal(map("Premier League", ""), 7_000_000_001);
console.log("ok  backup competitions get API-Football ids only on an exact match");
