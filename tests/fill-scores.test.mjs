import assert from "node:assert/strict";
import { fillScores } from "../api/_fillScores.js";

const date = new Date(Date.now() - 4 * 3600_000).toISOString();
const fx = (id, short, g, home = "Arsenal") => ({ fixture: { id, date, status: { short } }, teams: { home: { name: home }, away: { name: "Chelsea" } }, goals: { home: g, away: g }, score: {} });
const [row, other] = fillScores([fx(1, "NS", null), fx(2, "NS", null, "Leeds")], [fx(9, "FT", 2, "Arsenal FC")]);
assert.equal(row.fixture.id, 1);
assert.equal(row.fixture.status.short, "FT");
assert.equal(row.goals.home, 2);
assert.equal(other.goals.home, null);
console.log("ok  an overdue match takes its result from another source, only for the same two teams");
