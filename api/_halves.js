// The half-time settings stamped on each new prediction. Learned from graded matches, refreshed once a day.
import { env, sb } from "./_admin.js";
import { q } from "./_query.js";
import { storedGet, storedPut } from "./_jobs/football.js";
import { DEFAULT_HALF, fitHalfParams } from "../src/predictions/halves.js";
import { HALF_SEED } from "../src/predictions/halfSeed.js";

const KEY = "half:params:v1";
export const leagueKey = (r) => `${r.league_id}:${r.league_name || ""}`; // backup providers reuse numbers, so the name counts too

// rows: graded predictions { fixture_id, kickoff, league_id, league_name, home_goals, away_goals, half }
export function paramsFromRows(rows, { now = Date.now(), seed = HALF_SEED } = {}) {
  const seen = new Set(), all = [], leagues = new Map();
  for (const r of rows || []) {
    if (seen.has(Number(r.fixture_id)) || !r.half?.score) continue; // one row per match, not one per model
    seen.add(Number(r.fixture_id));
    const m = { htHome: r.half.score[0], htAway: r.half.score[1], home: r.home_goals, away: r.away_goals, at: Date.parse(r.kickoff) };
    all.push(m);
    leagues.set(leagueKey(r), [...(leagues.get(leagueKey(r)) || []), m]);
  }
  const overall = fitHalfParams(all, { now }); // `level` is learned over every competition together
  const out = { all: overall, leagues: {} };
  for (const key of new Set([...Object.keys(seed), ...leagues.keys()])) {
    const prior = { share: seed[key] ?? overall.share, level: overall.level };
    const fit = fitHalfParams(leagues.get(key), { now, prior, fitLevel: false });
    out.leagues[key] = { share: fit.share, level: overall.level, n: fit.n };
  }
  return out;
}

export const pickParams = (table, row) => {
  const p = table?.leagues?.[leagueKey(row)] || table?.all || DEFAULT_HALF;
  return { share: Math.round(p.share * 10000) / 10000, level: Math.round(p.level * 1000) / 1000 };
};

async function loadTable() {
  const saved = await storedGet(KEY, 1440);
  if (saved) return saved;
  const rows = [];
  for (let offset = 0; offset < 10000; offset += 1000) {
    const page = await sb(`/rest/v1/predictions?status=eq.graded&grade->half=not.is.null&select=fixture_id,kickoff,league_id,league_name,home_goals,away_goals,half:grade->half&order=kickoff.desc,fixture_id.asc,model.asc&limit=1000&offset=${q.int(offset)}`);
    if (!Array.isArray(page)) break;
    rows.push(...page);
    if (page.length < 1000) break;
  }
  const table = paramsFromRows(rows);
  await storedPut(KEY, table, 1440);
  return table;
}

// Adds prediction.half to rows about to be saved. Never stops a prediction from being recorded:
// on any failure, or with HALF_FIT=0, the rows go in without it and the defaults apply.
export async function stampHalf(rows) {
  if (!rows?.length || env("HALF_FIT") === "0") return rows;
  try {
    const table = await loadTable();
    for (const row of rows) row.prediction.half = pickParams(table, row);
  } catch (error) { console.error("half-time settings not read:", error?.message || error); }
  return rows;
}
