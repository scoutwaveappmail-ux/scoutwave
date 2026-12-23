#!/usr/bin/env node
// Checks your GOAL API key against the live service and shows how the app will read its answers.
//   GOAL_API_KEY=your_key node scripts/goal-probe.mjs            (today)
//   GOAL_API_KEY=your_key node scripts/goal-probe.mjs 2026-12-12
//   add --all to also sample leagues, teams, live matches, standings, lineups, events, videos, odds and predictions, so their
//     real field names can be seen before any of them is wired into the app (each costs one request of your allowance)
//   add --save to write the raw first rows to docs/goal-sample.json (handy to attach when something doesn't map)
// GOAL doesn't publish the field names of a fixture row (kick-off time, ids, crests), and the app looks for them under
// several likely names (api/_goalMap.js). This tells you which it found. If a line says MISSING, send me the printed
// "first row" (the key is never printed) or add the real field name to the list in api/_goalMap.js.
import fs from "node:fs";
import { goalGet } from "../api/_goalapi.js";
import { mapFixture, kickoffOf, statusOf } from "../api/_goalMap.js";

const key = String(process.env.GOAL_API_KEY || "").trim();
const all = process.argv.includes("--all");
if (!key) { console.error("Set GOAL_API_KEY first, e.g.  GOAL_API_KEY=abc123 node scripts/goal-probe.mjs"); process.exit(1); }
const arg = process.argv.slice(2).find((a) => /^\d{4}-\d{2}-\d{2}$/.test(a));
const day = arg || new Date().toISOString().slice(0, 10);
const save = process.argv.includes("--save");
const show = (v) => JSON.stringify(v, null, 2).split("\n").slice(0, 60).join("\n");

// Service status and coverage: public, no key, not counted against your allowance.
try {
  const st = await (await fetch("https://api.goal-api.com/v1/public/status", { signal: AbortSignal.timeout(6000) })).json();
  console.log(`GOAL service status: ${st.status ?? "unknown"}${st.updatedAt ? " (updated " + st.updatedAt + ")" : ""}`);
  const cov = await (await fetch("https://api.goal-api.com/v1/public/coverage", { signal: AbortSignal.timeout(6000) })).json();
  console.log(`Coverage: ${["leagues", "countries", "teams", "players", "fixtures"].filter((k) => cov[k] != null).map((k) => cov[k] + " " + k).join(", ")}\n`);
} catch { console.log("(Could not read GOAL's public status page; continuing.)\n"); }

console.log(`Asking GOAL for fixtures on ${day} (3 rows) ...`);
const got = await goalGet("/fixtures/date/" + day, { limit: 3, offset: 0 });
if (!got.ok) {
  console.error(`FAILED: ${got.kind} (HTTP ${got.status}): ${got.text}`);
  if (got.kind === "key") console.error("The key was rejected. Copy it again from https://goal-api.com/dashboard, with no spaces.");
  process.exit(2);
}
let left = got.remaining;
console.log(`OK. Requests left in your allowance: ${left ?? "(not reported)"}`);
const rows = Array.isArray(got.data) ? got.data : [];
if (!rows.length) { console.log("GOAL returned no matches for that day. Try another date, for example a weekend: node scripts/goal-probe.mjs 2026-12-13"); process.exit(0); }
console.log("\nFirst row, as GOAL sends it:\n" + show(rows[0]));
console.log("\nFields found on the row:", Object.keys(rows[0]).join(", "));

const r = rows[0];
const mapped = mapFixture(r);
const checks = [
  ["kick-off time", Boolean(kickoffOf(r)), kickoffOf(r)],
  ["home team name", Boolean(mapped?.teams.home.name), mapped?.teams.home.name],
  ["away team name", Boolean(mapped?.teams.away.name), mapped?.teams.away.name],
  ["league name", Boolean(mapped?.league.name), mapped?.league.name],
  ["home crest", Boolean(mapped?.teams.home.logo), mapped?.teams.home.logo],
  ["league crest", Boolean(mapped?.league.logo), mapped?.league.logo],
  ["status", Boolean(r.matchStatus || r.status), JSON.stringify(statusOf(r))],
];
console.log("\nHow the app reads it:");
for (const [name, ok, value] of checks) console.log(`  ${ok ? "ok     " : "MISSING"} ${name}${ok ? ": " + value : ""}`);
console.log(`\n${mapped ? "The app can show this match." : "The app CANNOT show this match yet (it needs a kick-off time and both team names)."}`);
const readable = rows.map(mapFixture).filter(Boolean).length;
console.log(`${readable} of ${rows.length} sample rows are readable.`);
const samples = { "fixtures/date": rows };
if (all) {
  const leagueId = r.league?.id ?? r.leagueId, fixtureId = r.id, teamId = r.homeTeam?.id ?? r.homeTeamId;
  const list = [
    ["fixtures/live", "/fixtures/live", { limit: 2 }],
    ["leagues", "/leagues", { limit: 2 }],
    ["teams", "/teams", { limit: 2 }],
    leagueId ? ["standings", "/standings/" + leagueId, {}] : null,
    fixtureId ? ["fixture", "/fixtures/" + fixtureId, {}] : null,
    fixtureId ? ["lineups", "/fixtures/" + fixtureId + "/lineups", {}] : null,
    fixtureId ? ["events", "/fixtures/" + fixtureId + "/events", {}] : null,
    fixtureId ? ["statistics", "/fixtures/" + fixtureId + "/statistics", {}] : null,
    fixtureId ? ["odds", "/fixtures/" + fixtureId + "/odds", {}] : null,
    fixtureId ? ["predictions", "/fixtures/" + fixtureId + "/predictions", {}] : null,
    teamId ? ["team", "/teams/" + teamId, {}] : null,
    ["videos/recent", "/videos/recent", { limit: 2 }],
  ].filter(Boolean);
  console.log("\nSampling the other endpoints (" + list.length + " requests) ...");
  for (const [name, path, params] of list) {
    const res = await goalGet(path, params);
    if (res.ok && res.remaining != null) left = res.remaining;
    if (!res.ok) { console.log(`\n- ${name}: ${res.kind} (HTTP ${res.status}) ${res.text}`); continue; }
    const first = Array.isArray(res.data) ? res.data[0] : res.data;
    samples[name] = Array.isArray(res.data) ? res.data.slice(0, 2) : res.data;
    console.log(`\n- ${name}: OK${Array.isArray(res.data) ? ", " + res.data.length + " rows" : ""}. Fields: ${first && typeof first === "object" ? Object.keys(first).join(", ") : "(empty)"}`);
  }
  console.log(`\nRequests left in your allowance: ${left ?? "(not reported)"} (the probe used ${list.length + 1}).`);
}
if (save) { fs.writeFileSync(new URL("../docs/goal-sample.json", import.meta.url), JSON.stringify(samples, null, 2)); console.log("Saved docs/goal-sample.json (contains match data only, never your key)"); }
process.exit(mapped ? 0 : 3);
