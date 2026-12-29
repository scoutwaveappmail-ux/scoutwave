import assert from "node:assert/strict";
process.env.HIGHLIGHTLY_API_KEY = "test";
const { highlightlyDetail, resetHighlightly, HIGHLIGHTLY_ID_BASE: BASE } = await import("../api/_highlightly.js");
const { arrangeRows } = await import("../src/utils/lineup.js");
const p = (id, position) => ({ id, name: "P" + id, number: id, position });
const side = (id) => ({ id, name: "T" + id, formation: "4-4-2", substitutes: [p(99, "Forward")],
  initialLineup: [[p(1, "Goalkeeper")], [2, 3, 4, 5].map((n) => p(n, "Defender")), [6, 7, 8, 9].map((n) => p(n, "Midfielder")), [10, 11].map((n) => p(n, "Forward"))] });
const reply = (body) => async () => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => body });

resetHighlightly();
globalThis.fetch = reply({ homeTeam: side(20), awayTeam: side(21) });
const lineups = await highlightlyDetail("fixtures/lineups", BASE + 5);
assert.equal(lineups.body[0].team.id, BASE + 20);
assert.deepEqual(arrangeRows(lineups.body[0].startXI, "4-4-2").map((r) => r.length), [1, 4, 4, 2]);
globalThis.fetch = reply([{ team: { id: 20, name: "T" }, time: "45+1", type: "Goal", playerId: 10, player: "A", assistingPlayerId: 0, assist: "B" }]);
const [goal] = (await highlightlyDetail("fixtures/events", BASE + 5)).body;
assert.deepEqual(goal.time, { elapsed: 45, extra: 1 });
assert.equal(goal.assist.id, null);
globalThis.fetch = reply([{ team: { id: 20, name: "T" }, statistics: [{ displayName: "Possession", value: 0.62 }] }]);
assert.equal((await highlightlyDetail("fixtures/statistics", BASE + 5)).body[0].statistics[0].value, "62%");
assert.equal(await highlightlyDetail("fixtures/lineups", 1234), null);
console.log("ok  Highlightly lineups, events and statistics come back in the app's shape");
