// Adds corner and card picks to upcoming predictions once enough match statistics exist.
// Costs: one season list per competition (shared with the other jobs' saved copy) and one request per 20 finished
// matches not read before. What was read is kept in api_cache, so each match is paid for once.
import { sb } from "../_admin.js";
import { q } from "../_query.js";
import { MODEL_VERSION } from "../../src/predictions/model.js";
import { matchesFrom } from "../../src/predictions/ratings.js";
import { tallyOf, tallyPicks, RECENT } from "../../src/predictions/tallies.js";
import { makeBudget, football, storedGet, storedPut } from "./football.js";

const DAY = 86400000;
const KEEP = 400 * 1440; // minutes: finished statistics do not change

export async function runTallies({ now = Date.now(), deadline = Date.now() + 60000 } = {}) {
  const summary = { job: "tallies", read: 0, updated: 0 };
  const rows = [];
  for (let offset = 0; offset < 10000; offset += 1000) {
    const page = (await sb(`/rest/v1/predictions?status=eq.pending&kickoff=gte.${q.iso(now)}&kickoff=lt.${q.iso(now + 3 * DAY)}&select=fixture_id,model,kickoff,league_id,season,home_id,away_id,prediction,inputs&order=kickoff.asc,fixture_id.asc,model.asc&limit=1000&offset=${q.int(offset)}`)) || [];
    rows.push(...page);
    if (page.length < 1000) break;
  }
  const lacks = (r) => !r.prediction?.corners;
  // Only rows from the main source carry ids this service knows.
  const main = rows.filter((r) => r.model === MODEL_VERSION && !r.inputs?.source);
  const waiting = new Set(rows.filter(lacks).map((r) => Number(r.fixture_id)));
  const leagues = new Map();
  for (const r of main) {
    if (!waiting.has(Number(r.fixture_id))) continue;
    const key = `${r.league_id}:${r.season}`;
    leagues.set(key, [...(leagues.get(key) || []), r]);
  }
  if (!leagues.size) return summary;
  const budget = await makeBudget();

  for (const [key, matches] of leagues) {
    if (Date.now() > deadline) break;
    const done = await football(budget, "fixtures", { league: matches[0].league_id, season: matches[0].season, status: "FT-AET-PEN" }, "cron", { cacheMinutes: 720 });
    if (!done) continue;
    const played = (done.response || []).filter((f) => matchesFrom([f]).length && Date.parse(f.fixture.date) < now)
      .sort((a, b) => Date.parse(b.fixture.date) - Date.parse(a.fixture.date));
    const known = (await storedGet(`tallies:${key}`, KEEP)) || {};
    const wanted = new Set();
    for (const id of new Set(matches.flatMap((m) => [m.home_id, m.away_id])))
      for (const f of played.filter((x) => x.teams.home.id === id || x.teams.away.id === id).slice(0, RECENT))
        if (known[f.fixture.id] === undefined) wanted.add(f.fixture.id);
    const ids = [...wanted];
    for (let i = 0; i < ids.length && Date.now() < deadline; i += 20) {
      const data = await football(budget, "fixtures", { ids: ids.slice(i, i + 20).join("-") });
      if (!data) break;
      for (const item of data.response || []) {
        const tally = tallyOf(item);
        // Statistics can arrive late: a match without them is asked about again until it is three days old.
        if (tally || now - Date.parse(item.fixture?.date) > 3 * DAY) { known[item.fixture.id] = tally; summary.read++; }
      }
      await storedPut(`tallies:${key}`, known, KEEP);
    }
    const history = played.map((f) => known[f.fixture.id]).filter(Boolean);
    for (const m of matches) {
      const picks = tallyPicks(history, m.home_id, m.away_id);
      if (!picks.corners) continue;
      // Every model's row gets the same figures; figures already recorded are left as they are.
      for (const r of rows.filter((x) => Number(x.fixture_id) === Number(m.fixture_id) && lacks(x))) {
        await sb(`/rest/v1/predictions?fixture_id=eq.${q.int(r.fixture_id)}&model=eq.${q.word(r.model)}&status=eq.pending`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: { prediction: { ...r.prediction, ...picks } } });
        summary.updated++;
      }
    }
  }
  return summary;
}
