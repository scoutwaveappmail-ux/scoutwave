// Run with:  node tests/fallback.test.mjs
import assert from "node:assert/strict";
import { loadAllLeagues, _resetLeagueListForTests } from "../src/utils/leagueList.js";

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
const down = () => Promise.reject(new Error("down"));
const live = () => Promise.resolve([{ league: { id: 500, name: "Live League", type: "League" }, country: { name: "X" } }]);

_resetLeagueListForTests();
const builtIn = await loadAllLeagues({ fetcher: down });
assert.ok(builtIn.some((e) => e.league.id === 39) && builtIn.some((e) => e.league.id === 399));
assert.equal(new Set(builtIn.map((e) => e.league.id)).size, builtIn.length);
console.log("ok  provider down, nothing saved: the built-in list, no error");

assert.equal((await loadAllLeagues({ fetcher: live }))[0].league.id, 500);
console.log("ok  the next visit asks again and gets the live list");

_resetLeagueListForTests();
assert.equal((await loadAllLeagues({ fetcher: down }))[0].league.id, 500);
console.log("ok  provider down later: the saved list");
