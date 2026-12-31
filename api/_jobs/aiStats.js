// The statistics sent to DeepSeek for each match, all from what the project already collects:
//   1. the statistical models' saved rows: expected goals, chances, goals per game, league averages, form, second opinion
//   2. finished results (season results from API-Football, or the backup sources' saved days): Elo, last five,
//      home/away form, failed to score, clean sheets, rest days, head-to-head (src/predictions/features.js)
import { sb } from "../_admin.js";
import { q } from "../_query.js";
import { MODEL_VERSION } from "../../src/predictions/model.js";
import { MODEL_VERSION as RATINGS } from "../../src/predictions/ratings.js";
import { matchesFrom } from "../../src/predictions/ratings.js";
import { buildFeatures } from "../../src/predictions/features.js";
import { makeBudget, football } from "./football.js";
import { matchBackup } from "./grade.js";

const DAY = 86400000;
const leagueKey = (fx) => `${fx.source}:${fx.league?.id}`;

async function modelRows(now, days) {
  const out = [];
  for (let offset = 0; offset < 20000; offset += 1000) {
    const page = (await sb(`/rest/v1/predictions?model=in.(${q.words([MODEL_VERSION, RATINGS])})&kickoff=gte.${q.iso(now)}&kickoff=lt.${q.iso(now + (days + 1) * DAY)}&select=fixture_id,model,kickoff,home_name,away_name,prediction,inputs&order=fixture_id.asc,model.asc&limit=1000&offset=${q.int(offset)}`)) || [];
    out.push(...page);
    if (page.length < 1000) break;
  }
  return out;
}

// Finished matches per competition, keyed by source so one provider's team ids are never read as another's.
async function histories(fixtures, deadline) {
  const out = new Map();
  for (const source of new Set(fixtures.map((f) => f.source))) {
    if (source === "apifootball") continue;
    const saved = (await sb(`/rest/v1/api_cache?key=like.${q.text(`backup-results:${source}:`)}*&select=data&order=fetched_at.desc&limit=90`).catch(() => null)) || [];
    for (const m of saved.flatMap((r) => r.data || [])) {
      const key = `${source}:${m.league}`;
      if (!out.has(key)) out.set(key, []);
      out.get(key).push({ date: m.at, home: m.home.id, away: m.away.id, hg: m.h, ag: m.a });
    }
  }
  const leagues = [...new Map(fixtures.filter((f) => f.source === "apifootball" && f.league?.id && f.league?.season).map((f) => [leagueKey(f), f])).values()];
  if (!leagues.length) return out;
  let budget;
  try { budget = await makeBudget(); } catch { return out; }
  for (let i = 0; i < leagues.length && Date.now() < deadline; i += 4) {
    await Promise.all(leagues.slice(i, i + 4).map(async (fx) => {
      // A saved copy is free. A new one costs one request, inside the usual daily budget.
      const spend = budget.lastError?.kind === "plan" ? { calls: 0, spent: 0 } : budget;
      const data = await football(spend, "fixtures", { league: fx.league.id, season: fx.league.season, status: "FT-AET-PEN" }, "cron", { cacheMinutes: 720 }).catch(() => null);
      if (data) out.set(leagueKey(fx), matchesFrom(data.response));
    }));
  }
  return out;
}

const tidy = (object) => Object.fromEntries(Object.entries(object).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => [k, typeof v === "number" ? Math.round(v * 100) / 100 : v]));

export function historyStats(fx, matches) {
  const at = Date.parse(fx.fixture.date);
  const earlier = (matches || []).filter((m) => m.date < at);
  const plays = (id) => earlier.some((m) => m.home === id || m.away === id);
  if (!plays(fx.teams.home.id) || !plays(fx.teams.away.id)) return null;
  const last = buildFeatures([...earlier, { date: at, home: fx.teams.home.id, away: fx.teams.away.id, hg: 0, ag: 0 }]).at(-1);
  return tidy(last.features);
}

// Map: fixture id -> { send, card }. `send` goes to DeepSeek; `card` is shown on the match page. No entry: no statistics.
export async function loadStats(fixtures, { now, days, deadline }) {
  const rows = await modelRows(now, days);
  const asList = rows.map((r) => ({ fixture: { id: Number(r.fixture_id), date: r.kickoff }, teams: { home: { name: r.home_name }, away: { name: r.away_name } } }));
  const byId = new Map();
  for (const r of rows) byId.set(Number(r.fixture_id), [...(byId.get(Number(r.fixture_id)) || []), r]);
  const history = await histories(fixtures, deadline);
  const out = new Map();
  for (const fx of fixtures) {
    let mine = byId.get(fx.fixture.id);
    if (!mine) {
      const hit = matchBackup({ home_name: fx.teams.home.name, away_name: fx.teams.away.name, kickoff: fx.fixture.date }, [...new Map(asList.map((a) => [a.fixture.id, a])).values()]);
      mine = hit ? byId.get(hit.fixture.id) : null;
    }
    const table = mine?.find((r) => r.model === MODEL_VERSION), rated = mine?.find((r) => r.model === RATINGS);
    const past = historyStats(fx, history.get(leagueKey(fx)));
    if (!table && !rated && !past) continue;
    const t = table?.prediction;
    out.set(fx.fixture.id, {
      send: tidy({
        tableModel: t ? { expectedGoals: t.xg, chancesPercent: t.probs, goalsPerGame: t.drivers, sample: tidy({ homeGames: t.basis?.gamesHome, awayGames: t.basis?.gamesAway, leagueAvgHomeGoals: t.basis?.leagueAvgHome, leagueAvgAwayGoals: t.basis?.leagueAvgAway }), recentForm: table.inputs?.form, signals: t.thirdEye?.checks } : null,
        ratingsModel: rated ? { expectedGoals: rated.prediction.xg, chancesPercent: rated.prediction.probs, attackDefence: rated.prediction.basis?.ratings } : null,
        results: past,
      }),
      card: t ? { drivers: t.drivers, basis: t.basis, thirdEye: t.thirdEye, pick: t.pick, form: table.inputs?.form, games: Math.min(t.basis?.gamesHome ?? 0, t.basis?.gamesAway ?? 0) } : null,
    });
  }
  return out;
}
