// Run with:  node tests/goalapi.test.mjs   (no network; both providers are faked)
// GOAL API as a second source: the client's contract, the mapping into API-Football's shape, and when the proxy uses it.
// NOTE: GOAL does not publish its row field names (kick-off, ids, crests), so the rows below use the documented names
// plus the likeliest alternatives. Run scripts/goal-probe.mjs with a real key to check them against the live API.
import assert from "node:assert/strict";
let passed = 0; const test = async (name, fn) => { await fn(); passed++; console.log("ok  " + name); };
process.env.SCOUTWAVE_FOOTBALL_API_KEY = "af-key"; process.env.GOAL_API_KEY = "goal-secret-key";
delete process.env.SUPABASE_SERVICE_ROLE_KEY; delete process.env.GOAL_API_MODE;
const { mapFixture, mapFixtures, goalNumericId, isGoalId, GOAL_ID_BASE, kickoffOf, statusOf } = await import("../api/_goalMap.js");
const { goalGet, goalServes, resetGoal, goalMode } = await import("../api/_goalapi.js");
const { resetBreaker } = await import("../api/_breaker.js");
const { default: handler } = await import("../api/football.js");

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const row = (n, extra = {}) => ({ id: "m" + n, matchStatus: "SCHEDULED", homeTeam: { id: "t" + n, name: "Home " + n, logo: "https://img/h" + n + ".png" }, awayTeam: { id: "u" + n, name: "Away " + n }, homeScore: null, awayScore: null, kickoffTime: "2026-12-09T15:00:00Z", league: { id: "l1", name: "Premier League", country: "England" }, ...extra });

await test("ids: a GOAL id can never equal an API-Football id, and the same id is always the same number", () => {
  assert.equal(goalNumericId("123"), GOAL_ID_BASE + 123);
  assert.equal(goalNumericId("65f1c0ab9d1e"), goalNumericId("65f1c0ab9d1e"));
  assert.notEqual(goalNumericId("65f1c0ab9d1e"), goalNumericId("65f1c0ab9d1f"));
  for (const id of ["1", "999999999", "abc", "65f1c0ab9d1e2b3c4d5e6f70"]) assert.ok(isGoalId(goalNumericId(id)) && goalNumericId(id) < Number.MAX_SAFE_INTEGER);
  assert.ok(!isGoalId(1_500_000), "API-Football ids are below the base");
  assert.equal(goalNumericId(""), null);
});
await test("kick-off time is found under several field names, a date plus a time is combined, no zone means UTC", () => {
  assert.equal(kickoffOf({ kickoffTime: "2026-12-09T15:00:00Z" }), "2026-12-09T15:00:00.000Z");
  assert.equal(kickoffOf({ matchDate: "2026-12-09", matchTime: "19:45" }), "2026-12-09T19:45:00.000Z");
  assert.equal(kickoffOf({ startTime: "2026-12-09 12:30:00" }), "2026-12-09T12:30:00.000Z");
  assert.equal(kickoffOf({ date: 1796828400 }), new Date(1796828400 * 1000).toISOString());
  assert.equal(kickoffOf({ foo: "bar" }), null); assert.equal(kickoffOf({ date: "soon" }), null);
});
await test("status: GOAL's names become API-Football's, a live match says which half, the minute is read from either field", () => {
  assert.deepEqual(statusOf({ matchStatus: "SCHEDULED" }), { long: "Not Started", short: "NS", elapsed: null, extra: null });
  assert.equal(statusOf({ matchStatus: "FINISHED" }).short, "FT"); assert.equal(statusOf({ matchStatus: "AFTER_ET" }).short, "AET"); assert.equal(statusOf({ matchStatus: "AFTER_PEN" }).short, "PEN");
  assert.equal(statusOf({ matchStatus: "HALF_TIME" }).short, "HT"); assert.equal(statusOf({ matchStatus: "POSTPONED" }).short, "PST");
  assert.deepEqual([statusOf({ matchStatus: "LIVE", matchPeriod: "SECOND_HALF", matchElapsed: 67 }).short, statusOf({ matchStatus: "LIVE", matchPeriod: "SECOND_HALF", matchElapsed: 67 }).elapsed], ["2H", 67]);
  assert.equal(statusOf({ matchStatus: "LIVE", matchMinute: "34'" }).elapsed, 34);
  assert.equal(statusOf({ matchStatus: "LIVE" }).short, "LIVE");
  assert.equal(statusOf({ status: "in play" }).short, "LIVE"); assert.equal(statusOf({}).short, "NS");
});
await test("a fixture row becomes an API-Football fixture the app can show", () => {
  const live = mapFixture(row(1, { matchStatus: "LIVE", matchPeriod: "FIRST_HALF", matchElapsed: 23, homeScore: 2, awayScore: 1, homeTeamHalftimeScore: 0 }));
  assert.equal(live.fixture.status.short, "1H"); assert.equal(live.fixture.status.elapsed, 23);
  assert.deepEqual(live.goals, { home: 2, away: 1 }); assert.equal(live.teams.home.winner, true); assert.equal(live.teams.away.winner, false);
  assert.equal(live.teams.home.name, "Home 1"); assert.equal(live.teams.home.logo, "https://img/h1.png"); assert.equal(live.teams.away.logo, "");
  assert.equal(live.league.name, "Premier League"); assert.equal(live.league.country, "England");
  assert.equal(live.fixture.date, "2026-12-09T15:00:00.000Z"); assert.equal(live.fixture.timestamp, Date.parse("2026-12-09T15:00:00Z") / 1000);
  assert.ok(isGoalId(live.fixture.id) && isGoalId(live.teams.home.id) && isGoalId(live.league.id));
  const ft = mapFixture(row(2, { matchStatus: "FINISHED", homeScore: 1, awayScore: 1 }));
  assert.deepEqual(ft.score.fulltime, { home: 1, away: 1 }); assert.equal(ft.teams.home.winner, null, "a draw has no winner");
  const ns = mapFixture(row(3, { homeScore: 0, awayScore: 0 }));
  assert.deepEqual(ns.goals, { home: null, away: null }, "no score before kick-off");
  // flat field names
  const flat = mapFixture({ id: 77, status: "FINISHED", homeTeamName: "Ajax", awayTeamName: "PSV", homeScore: 3, awayScore: 0, matchDate: "2026-12-09", matchTime: "18:00", leagueName: "Eredivisie", countryName: "Netherlands" });
  assert.equal(flat.teams.home.name, "Ajax"); assert.equal(flat.league.name, "Eredivisie"); assert.equal(flat.fixture.id, GOAL_ID_BASE + 77);
  // rows that can't be shown are left out, not guessed
  assert.equal(mapFixture(row(4, { kickoffTime: undefined })), null); assert.equal(mapFixture(row(5, { homeTeam: {} })), null); assert.equal(mapFixture(null), null);
  const list = mapFixtures([row(9, { kickoffTime: "2026-12-09T20:00:00Z" }), null, row(8, { kickoffTime: "2026-12-09T12:00:00Z" })]);
  assert.deepEqual(list.map((f) => f.teams.home.name), ["Home 8", "Home 9"], "in kick-off order");
});

await test("the client sends the key as a Bearer token, reads the envelope, and pages by limit and offset", async () => {
  resetGoal(); const seen = [];
  globalThis.fetch = async (url, init) => { seen.push({ url: String(url), auth: init.headers.Authorization }); return json({ success: true, data: [row(1)], pagination: { total: 1 } }, 200, { "x-ratelimit-remaining": "900" }); };
  const got = await goalGet("/fixtures/date/2026-12-09", { limit: 100, offset: 0 });
  assert.equal(got.ok, true); assert.equal(got.data.length, 1); assert.equal(got.remaining, 900);
  assert.equal(seen[0].url, "https://api.goal-api.com/v1/fixtures/date/2026-12-09?limit=100&offset=0"); assert.equal(seen[0].auth, "Bearer goal-secret-key");
});
await test("errors are classified, and a rejected key or an exhausted allowance stops further calls", async () => {
  resetGoal(); let calls = 0;
  globalThis.fetch = async () => { calls++; return json({ success: false, message: "Invalid API key" }, 401); };
  const params = new URLSearchParams({ date: "2026-12-09" });
  assert.equal(await goalServes("fixtures", params), null); assert.equal(calls, 1);
  assert.equal(await goalServes("fixtures", params), null); assert.equal(calls, 1, "not asked again after the key was rejected");
  resetGoal(); calls = 0;
  globalThis.fetch = async () => { calls++; return json({ success: false, message: "slow down" }, 429, { "retry-after": "90" }); };
  assert.equal(await goalServes("fixtures", params), null); assert.equal(await goalServes("fixtures", params), null); assert.equal(calls, 1, "paused after a 429");
  resetGoal();
  globalThis.fetch = async () => { throw new Error("offline"); };
  assert.equal(await goalServes("fixtures", params), null, "a network failure is null, never a throw");
  resetGoal();
  globalThis.fetch = async () => json({ success: true, data: [row(1)] }, 200, { "x-ratelimit-remaining": "3", "x-ratelimit-reset": String(Math.floor(Date.now() / 1000) + 3600) });
  assert.ok(await goalServes("fixtures", params)); calls = 0;
  globalThis.fetch = async () => { calls++; return json({ success: true, data: [] }); };
  assert.equal(await goalServes("fixtures", params), null); assert.equal(calls, 0, "stopped before the allowance ran out");
});
await test("only day and live lists are served; a day with more than 100 matches takes more pages; unreadable rows aren't passed off as nothing", async () => {
  resetGoal(); const urls = [];
  globalThis.fetch = async (url) => { urls.push(String(url)); const off = Number(new URL(url).searchParams.get("offset")); return json({ success: true, data: off === 0 ? Array.from({ length: 100 }, (_, i) => row(i)) : Array.from({ length: 20 }, (_, i) => row(100 + i)) }); };
  const big = await goalServes("fixtures", new URLSearchParams({ date: "2026-12-09", timezone: "Europe/London" }));
  assert.equal(big.body.length, 120); assert.equal(urls.length, 2); assert.equal(big.source, "goal");
  assert.match(big.cache, /s-maxage=\d+/);
  urls.length = 0;
  for (const [endpoint, q] of [["standings", { league: "39", season: "2026" }], ["fixtures", { team: "33", next: "5" }], ["fixtures", { id: "123" }], ["fixtures", { date: "tomorrow" }], ["teams", { id: "33" }], ["fixtures", { date: "2026-12-09", league: "39" }]]) assert.equal(await goalServes(endpoint, new URLSearchParams(q)), null, endpoint + JSON.stringify(q));
  assert.equal(urls.length, 0, "GOAL is never asked for what it can't answer in the app's terms");
  const live = await goalServes("fixtures", new URLSearchParams({ live: "all" })); assert.match(urls[0], /\/fixtures\/live\?/); assert.ok(live);
  resetGoal(); globalThis.fetch = async () => json({ success: true, data: [{ id: "x", weird: true }] });
  assert.equal(await goalServes("fixtures", new URLSearchParams({ date: "2026-12-09" })), null, "rows that can't be read: no answer, so API-Football is asked");
  resetGoal(); globalThis.fetch = async () => json({ success: true, data: [] });
  assert.deepEqual((await goalServes("fixtures", new URLSearchParams({ date: "2026-12-09" }))).body, [], "a genuinely empty day is an answer");
  assert.equal(await goalServes("fixtures", new URLSearchParams({ date: "2026-12-09" }), { allowEmpty: false }), null, "unless API-Football should double-check");
});

// ---- the proxy ------------------------------------------------------------------------------------------------
const call = async (query) => {
  const out = { headers: {} };
  const res = { setHeader: (k, v) => { out.headers[k] = v; }, status(c) { out.code = c; return this; }, json(b) { out.body = b; return this; } };
  await handler({ method: "GET", query }, res); return out;
};
const world = ({ af, goal }) => { const hits = { af: 0, goal: 0 }; globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (u.includes("goal-api.com")) { hits.goal++; return goal(u, init); }
  if (u.endsWith("/status")) return json({ response: {} });
  hits.af++; return af(u, init);
}; return hits; };
const afOk = () => json({ response: [{ fixture: { id: 1, status: { short: "NS" }, date: "2026-12-09T15:00:00Z" }, source: "af" }] });
const afQuota = () => json({ errors: { requests: "You have reached the request limit for the day." }, response: [] });
const goalOk = () => json({ success: true, data: [row(1), row(2, { matchStatus: "LIVE", matchPeriod: "FIRST_HALF", matchElapsed: 10, homeScore: 1, awayScore: 0 })] });
const day = { endpoint: "fixtures", date: "2026-12-09" };

await test("default (fallback) mode: API-Football answers when it can, and GOAL is not asked", async () => {
  resetBreaker(); resetGoal(); const hits = world({ af: afOk, goal: goalOk });
  const r = await call(day); assert.equal(r.code, 200); assert.equal(r.body[0].source, "af"); assert.equal(r.headers["X-Data-Source"], undefined); assert.equal(hits.goal, 0);
});
await test("when API-Football refuses the request, GOAL answers the same question, in API-Football's shape", async () => {
  resetBreaker(); resetGoal(); const hits = world({ af: afQuota, goal: goalOk });
  const r = await call(day);
  assert.equal(r.code, 200); assert.equal(r.headers["X-Data-Source"], "goal"); assert.equal(r.body.length, 2);
  assert.equal(r.body[0].teams.home.name, "Home 1"); assert.equal(r.body[1].fixture.status.short, "1H"); assert.match(r.headers["Cache-Control"], /s-maxage=30/);
  assert.equal(hits.goal, 1);
  assert.ok(!JSON.stringify(r.body).includes("goal-secret-key"), "the key never reaches the browser");
});
await test("while API-Football is blocked (limit reached), day and live lists keep working from GOAL and nothing else changes", async () => {
  resetBreaker(); resetGoal(); const hits = world({ af: afQuota, goal: goalOk });
  await call(day); const afAfterTrip = hits.af;
  const again = await call({ endpoint: "fixtures", date: "2026-12-10" }); assert.equal(again.code, 200); assert.equal(again.headers["X-Data-Source"], "goal");
  const live = await call({ endpoint: "fixtures", live: "all" }); assert.equal(live.code, 200);
  const standings = await call({ endpoint: "standings", league: "39", season: "2026" });
  assert.equal(standings.code, 429, "what GOAL can't answer still says so"); assert.equal(standings.body.code, "FOOTBALL_API_RATE_LIMIT");
  assert.equal(hits.af, afAfterTrip, "API-Football was not asked again while blocked");
});
await test("without an API-Football key, GOAL answers day lists; everything else is the same \"unavailable\" as before", async () => {
  resetBreaker(); resetGoal(); const saved = process.env.SCOUTWAVE_FOOTBALL_API_KEY; delete process.env.SCOUTWAVE_FOOTBALL_API_KEY;
  const hits = world({ af: afOk, goal: goalOk });
  const r = await call(day); assert.equal(r.code, 200); assert.equal(r.headers["X-Data-Source"], "goal");
  const other = await call({ endpoint: "teams", id: "33" }); assert.equal(other.code, 503); assert.equal(other.body.code, "FOOTBALL_API_PROVIDER_ERROR");
  assert.equal(hits.af, 0); process.env.SCOUTWAVE_FOOTBALL_API_KEY = saved;
});
await test("if GOAL fails too, the visitor gets the original answer, not a new kind of error", async () => {
  resetBreaker(); resetGoal(); world({ af: afQuota, goal: () => json({ success: false, message: "down" }, 500) });
  const r = await call(day); assert.equal(r.code, 429); assert.equal(r.body.code, "FOOTBALL_API_RATE_LIMIT"); assert.equal(r.headers["X-Data-Source"], undefined);
});
await test("without a GOAL key nothing changes and GOAL is never contacted", async () => {
  resetBreaker(); resetGoal(); const keep = process.env.GOAL_API_KEY; delete process.env.GOAL_API_KEY;
  const hits = world({ af: afQuota, goal: goalOk }); const r = await call(day);
  assert.equal(r.code, 429); assert.equal(hits.goal, 0); process.env.GOAL_API_KEY = keep;
});
await test("GOAL_API_MODE=first: GOAL answers day lists and API-Football is left alone; an empty answer is double-checked", async () => {
  resetBreaker(); resetGoal(); process.env.GOAL_API_MODE = "first"; assert.equal(goalMode(), "first");
  let hits = world({ af: afOk, goal: goalOk });
  const r = await call(day); assert.equal(r.headers["X-Data-Source"], "goal"); assert.equal(hits.af, 0);
  const team = await call({ endpoint: "fixtures", team: "33", next: "3" }); assert.equal(team.body[0].source, "af", "what GOAL can't answer goes to API-Football"); assert.equal(hits.af, 1);
  resetGoal(); hits = world({ af: afOk, goal: () => json({ success: true, data: [] }) });
  const empty = await call({ endpoint: "fixtures", date: "2026-12-11" }); assert.equal(empty.body[0].source, "af"); assert.equal(hits.goal, 1); assert.equal(hits.af, 1);
  delete process.env.GOAL_API_MODE;
});
await test("GOAL_API_MODE=off and unknown values: off never uses GOAL, anything else means fallback", async () => {
  resetBreaker(); resetGoal(); process.env.GOAL_API_MODE = "off"; assert.equal(goalMode(), "off");
  const hits = world({ af: afQuota, goal: goalOk }); const r = await call(day); assert.equal(r.code, 429); assert.equal(hits.goal, 0);
  process.env.GOAL_API_MODE = "banana"; assert.equal(goalMode(), "fallback"); delete process.env.GOAL_API_MODE;
});
await test("a 402 (this kind of request isn't on the plan) stops only that kind of request, not all of GOAL", async () => {
  resetGoal(); let live = 0, day = 0;
  globalThis.fetch = async (url) => { if (String(url).includes("/fixtures/live")) { live++; return json({ success: false, message: "Upgrade your plan", code: "PLAN_UPGRADE_REQUIRED" }, 402); } day++; return json({ success: true, data: [row(1)] }); };
  assert.equal(await goalServes("fixtures", new URLSearchParams({ live: "all" })), null); assert.equal(live, 1);
  assert.equal(await goalServes("fixtures", new URLSearchParams({ live: "all" })), null); assert.equal(live, 1, "not asked again for live");
  assert.ok(await goalServes("fixtures", new URLSearchParams({ date: "2026-12-09" })), "day lists still work"); assert.equal(day, 1);
});
await test("GOAL gets a fixed time budget: a slow service never keeps the visitor waiting, and half a day is never passed off as a day", async () => {
  resetGoal(); process.env.GOAL_API_TIMEOUT_MS = "200";
  const keepAlive = setInterval(() => {}, 50); // AbortSignal.timeout does not keep a bare test process alive; a real request does
  globalThis.fetch = (url, init) => new Promise((resolve, reject) => { init.signal.addEventListener("abort", () => reject(new Error("aborted"))); });
  const t0 = Date.now(); const out = await goalServes("fixtures", new URLSearchParams({ date: "2026-12-09" }));
  assert.equal(out, null); assert.ok(Date.now() - t0 < 1500, "gave up in time: " + (Date.now() - t0) + " ms");
  resetGoal(); // the first page is quick, the second hangs: no partial answer
  let n = 0;
  globalThis.fetch = (url, init) => (++n === 1 ? Promise.resolve(json({ success: true, data: Array.from({ length: 100 }, (_, i) => row(i)) })) : new Promise((resolve, reject) => init.signal.addEventListener("abort", () => reject(new Error("aborted")))));
  assert.equal(await goalServes("fixtures", new URLSearchParams({ date: "2026-12-09" })), null, "incomplete: not served");
  delete process.env.GOAL_API_TIMEOUT_MS; clearInterval(keepAlive);
});
console.log(`\n${passed} passed`);
