// Run with:  node tests/seo-predicted-days.test.mjs   (no network; the database and the football service are faked)
// The predictions page for a coming day is built from our own predictions table: no football API request. Today's page
// (live scores, results) still asks the football service.
import assert from "node:assert/strict";
Object.assign(process.env, { SUPABASE_SERVICE_ROLE_KEY: "k", SCOUTWAVE_FOOTBALL_API_KEY: "football-key", SEO_SHOW_PICKS: "1" });
let passed = 0; const test = async (name, fn) => { await fn(); passed++; console.log("ok  " + name); };
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const asked = [], queries = [];
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json" } });
const row = (id, hours, extra = {}) => ({ fixture_id: id, model: "poisson-v2", made_at: new Date(Date.now() - 36e5).toISOString(), kickoff: new Date(Date.parse(day(1) + "T00:00:00Z") + hours * 36e5).toISOString(), league_id: 39, league_name: "Premier League", home_id: id * 10, home_name: "Arsenal " + id, away_id: id * 10 + 1, away_name: "Chelsea " + id, prediction: { pick: "home", pickProb: 61, confidence: "high", probs: { home: 61, draw: 22, away: 17 }, over25: 55, likelyScore: { home: 2, away: 1 } }, ...extra });
let rows = [row(1, 15), row(2, 17.5), { ...row(2, 17.5), made_at: new Date().toISOString() }];
globalThis.fetch = async (url) => {
  const u = new URL(url); asked.push(u.host + u.pathname);
  if (u.pathname.endsWith("/predictions")) { queries.push(decodeURIComponent(u.search)); return json(rows); }
  if (u.host.includes("api-sports") || u.host.includes("api-football")) return json({ response: [], errors: [] });
  return json([]);
};
const { renderPage } = await import("../api/_seoPages.js");
const origin = "https://app.myscoutwave.com";

await test("a coming day's predictions page lists the predicted matches and asks no football API", async () => {
  asked.length = 0; queries.length = 0;
  const page = await renderPage("/predictions/" + day(1), origin);
  assert.equal(page.status ?? 200, 200);
  assert.ok(page.html.includes("Arsenal 1") && page.html.includes("Chelsea 2"), "teams are on the page");
  assert.ok(page.html.includes("/match/1") && page.html.includes("/match/2"), "each links to its match page");
  assert.ok(page.html.includes("Premier League"), "grouped by competition");
  assert.ok(page.html.includes("61%"), "the prediction is shown");
  assert.equal((page.html.match(/\/match\/2/g) || []).length, (page.html.match(/\/match\/1/g) || []).length, "a match with two rows appears once");
  assert.ok(!asked.some((h) => /api-sports|api-football/.test(h)), "the football service was not asked: " + asked.join(" "));
  assert.ok(queries.some((x) => /kickoff=gte\./.test(x) && /kickoff=lt\./.test(x)), "one query for the day by kick-off");
});
await test("if the database has nothing for that day, the page still comes from the football service", async () => {
  rows = []; asked.length = 0;
  await renderPage("/predictions/" + day(2), origin);
  assert.ok(asked.some((h) => /api-sports|api-football/.test(h)), "fell back: " + asked.join(" "));
});
await test("today's predictions page still uses the football service (it shows live scores and results)", async () => {
  rows = [row(1, 15)]; asked.length = 0;
  await renderPage("/predictions", origin);
  assert.ok(asked.some((h) => /api-sports|api-football/.test(h)), asked.join(" "));
});
console.log(passed + " passed");
