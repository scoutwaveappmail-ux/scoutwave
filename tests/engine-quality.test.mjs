import test from "node:test";
import assert from "node:assert/strict";
import { firstRows } from "../server/predictions.js";
import { rowsFromPredictions, runComplete } from "../api/_predict.js";
import { predictFromTable, scoreMatrix } from "../src/predictions/model.js";

const side = (played, gf, ga) => ({ played, goals: { for: gf, against: ga } });
const row = (id, gf, ga) => ({ team: { id }, home: side(10, gf, ga), away: side(10, gf, ga) });
const rows = [row(1, 20, 8), row(2, 8, 20)];

test("1-1 regression: missing statistics are rejected, not turned into the same forecast", () => {
  const bare = [1, 2].map((id) => ({ team: { id }, all: { played: 20, win: 10, draw: 5 } }));
  const nulls = [row(1, null, null), row(2, null, null)];
  for (const r of [bare, nulls]) assert.equal(predictFromTable({ homeId: 1, awayId: 2, rows: r }), null);
});

test("1X2, exact score, over 2.5 and BTTS all come from one normalised grid", () => {
  const p = predictFromTable({ homeId: 1, awayId: 2, rows });
  const sum = (f) => p.matrix.reduce((s, r, i) => s + r.reduce((t, v, j) => t + (f(i, j) ? v : 0), 0), 0);
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.006, `${a} vs ${b}`);
  near(sum(() => true), 1);
  near(sum((i, j) => i > j), p.exact.home);
  near(sum((i, j) => i === j), p.exact.draw);
  near(sum((i, j) => i + j > 2), p.exact.over25);
  near(sum((i, j) => i && j), p.exact.btts);
  assert.equal(p.matrix[p.likelyScore.home][p.likelyScore.away], Math.max(...p.matrix.flatMap((row, i) => row.filter((_, j) => (i > j ? "home" : i < j ? "away" : "draw") === p.pick))));
});

test("swapping home and away changes the forecast the right way", () => {
  const a = predictFromTable({ homeId: 1, awayId: 2, rows }), b = predictFromTable({ homeId: 2, awayId: 1, rows });
  assert.ok(a.xg.home > a.xg.away && b.xg.home < b.xg.away);
});

test("per-match figures that are missing are not read as zero", () => {
  const team = (id) => ({ id, league: { fixtures: { played: { home: 5, away: 5, total: 10 } }, goals: { for: { total: { home: null, away: 4, total: 4 } }, against: { total: { home: 3, away: 4, total: 7 } } } } });
  const made = rowsFromPredictions({ teams: { home: team(1), away: team(2) } });
  assert.equal(predictFromTable({ homeId: 1, awayId: 2, rows: made }), null);
});

test("the grid stays finite at the highest expected goals", () => {
  assert.ok(scoreMatrix(4.5, 4.5).flat().every((v) => v >= 0 && Number.isFinite(v)));
});

test("a scheduled run counts as done only when nothing is left over", () => {
  const ok = { fixtures: 10, days: 7, daysReached: 7, uncovered: 0, writeErrors: 0, leaguesSkipped: 0 };
  assert.equal(runComplete(ok), true);
  for (const bad of [{ uncovered: 3 }, { daysReached: 1 }, { writeErrors: 1 }, { skipped: "no requests" }, { fixtures: 0 }]) assert.equal(runComplete({ ...ok, ...bad }), false);
});

test("rows recorded together show the current model, whatever order they arrive in", () => {
  const at = "2026-12-30T05:15:00Z";
  const [shown] = firstRows([{ fixture_id: 1, model: "poisson-v1", made_at: at }, { fixture_id: 1, model: "poisson-v2", made_at: at }]);
  assert.equal(shown.model, "poisson-v2");
});
