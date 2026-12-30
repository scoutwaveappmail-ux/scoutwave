// Records predictions from the backup providers when API-Football can't list matches. The backups have no league
// tables, so a table is built from their recent finished matches. Picks made this way are marked low confidence.
import { env, sb } from "./_admin.js";
import { providerSettings, providerOrder, SECONDARY } from "./_providers.js";
import { statsFromRows } from "./_jobs/aiStats.js";
import { predictWithAI, aiMode } from "./_jobs/aiPredict.js";
import { ALL_MODELS, AI_MODEL, deepseekOnly } from "./_models.js";
import { MODEL_VERSION } from "../src/predictions/model.js";
import { q } from "./_query.js";

const DAY = 86400000;
const day = (ms) => new Date(ms).toISOString().slice(0, 10);
const setting = (name, fallback) => (env(name) !== "" && Number.isFinite(Number(env(name))) ? Number(env(name)) : fallback);

export function tableFromResults(matches) {
  const teams = new Map();
  const blank = () => ({ played: 0, win: 0, draw: 0, lose: 0, goals: { for: 0, against: 0 } });
  for (const m of [...matches].sort((a, b) => a.at - b.at)) {
    for (const [team, venue, gf, ga] of [[m.home, "home", m.h, m.a], [m.away, "away", m.a, m.h]]) {
      if (!teams.has(team.id)) teams.set(team.id, { team, home: blank(), away: blank(), all: blank(), form: "" });
      const row = teams.get(team.id), r = gf > ga ? "win" : gf < ga ? "lose" : "draw";
      for (const s of [row[venue], row.all]) { s.played++; s[r]++; s.goals.for += gf; s.goals.against += ga; }
      row.form = (row.form + { win: "W", draw: "D", lose: "L" }[r]).slice(-5);
    }
  }
  return [...teams.values()];
}

export async function predictFromBackups({ now, deadline, storedGet, storedPut, match }) {
  const out = { source: null, fixtures: 0, predicted: 0, shadow: 0, thin: 0, already: 0, daysRead: 0 };
  const list = async (id, date) => {
    try { return (await SECONDARY[id]("fixtures", new URLSearchParams({ date }), { allowEmpty: true }))?.body || null; } catch { return null; }
  };
  const history = Math.max(1, setting("PREDICT_BACKUP_HISTORY_DAYS", 60));
  const minGames = Math.max(1, setting("PREDICT_BACKUP_MIN_GAMES", 3));

  const only = deepseekOnly();
  const stats = new Map();
  if (only && aiMode() === "off") return out;
  const taken = []; // matches recorded from an earlier provider in this run
  for (const id of providerOrder(await providerSettings()).filter((i) => SECONDARY[i])) {
    const upcoming = [];
    const ahead = Math.max(1, Math.min(14, Math.floor(setting("PREDICT_DAYS", only ? 3 : 8))));
    const first = only ? 1 : 0; // today counts as day one
    for (let i = 0; i < ahead; i++) {
      for (const fx of (await list(id, day(now + (i + first) * DAY))) || []) {
        if (fx.fixture?.status?.short === "NS" && Date.parse(fx.fixture.date) >= now + 10 * 60000 && fx.league?.id && fx.teams?.home?.id && fx.teams?.away?.id) upcoming.push(fx);
      }
    }
    if (!upcoming.length) continue; // try the next provider
    if (out.source && Date.now() > deadline - 8000) break; // no time for another one this run
    out.source ||= id;
    out.historyDays = history;
    out.fixtures += upcoming.length;
    let daysRead = 0;

    // Past results. A finished day never changes, so it is saved and bought only once; a few new days per run.
    const results = new Map(); // league id -> matches
    let buys = Math.max(0, setting("PREDICT_BACKUP_FETCH", 20));
    for (let i = 1; i <= history && Date.now() < deadline - 8000; i++) {
      const date = day(now - i * DAY), key = `backup-results:${id}:${date}`;
      let found = i > 1 ? await storedGet(key, 90 * 1440) : null;
      if (!found) {
        if (buys <= 0) continue;
        buys--;
        const all = await list(id, date);
        if (!all) continue;
        found = all.filter((fx) => fx.fixture?.status?.short === "FT" && Number.isFinite(fx.score?.fulltime?.home) && Number.isFinite(fx.score?.fulltime?.away))
          .map((fx) => ({ league: fx.league?.id, at: Date.parse(fx.fixture.date), home: { id: fx.teams.home.id, name: fx.teams.home.name }, away: { id: fx.teams.away.id, name: fx.teams.away.name }, h: fx.score.fulltime.home, a: fx.score.fulltime.away }));
        if (i > 1) await storedPut(key, found, 90 * 1440);
      }
      daysRead++;
      for (const m of found) results.set(m.league, [...(results.get(m.league) || []), m]);
    }

    out.daysRead = out.source === id ? daysRead : Math.min(out.daysRead, daysRead);

    // Skip matches already recorded, under this id or (same teams and time) under another provider's.
    const stored = (await sb(`/rest/v1/predictions?kickoff=gte.${q.iso(now)}&kickoff=lt.${q.iso(now + (ahead + first) * DAY)}&model=eq.${q.word(only ? AI_MODEL : MODEL_VERSION)}&select=fixture_id,kickoff,home_name,away_name&limit=2000`)) || [];
    const asList = stored.map((r) => ({ fixture: { id: r.fixture_id, date: r.kickoff }, teams: { home: { name: r.home_name }, away: { name: r.away_name } } })).concat(taken);
    const rows = [];
    for (const fx of upcoming) {
      const home = fx.teams.home, away = fx.teams.away;
      const row = { home_name: home.name, away_name: away.name, kickoff: fx.fixture.date };
      if (asList.some((s) => Number(s.fixture.id) === fx.fixture.id) || match(row, asList)) { out.already++; continue; }
      const table = tableFromResults(results.get(fx.league.id) || []);
      if (only) {
        const found = statsFromRows(table, home.id, away.id, now);
        if (found) stats.set(fx.fixture.id, found);
        taken.push(fx); rows.push(fx); continue;
      }
      const games = (t) => table.find((r) => r.team.id === t)?.all.played || 0;
      if (games(home.id) < minGames || games(away.id) < minGames) { out.thin++; continue; }
      taken.push(fx);
      const formOf = (t) => (table.find((r) => r.team.id === t)?.form || "").split("");
      const form = { home: formOf(home.id), away: formOf(away.id) };
      for (const { model, predict, needsMatches } of ALL_MODELS) {
        if (needsMatches) continue;
        const prediction = predict({ homeId: home.id, awayId: away.id, rows: table, form, matches: null, now });
        if (!prediction) { if (model === MODEL_VERSION) break; continue; }
        const { matrix, exact, ...shown } = prediction;
        Object.assign(shown, { fixtureId: fx.fixture.id, confidence: "low" });
        rows.push({
          fixture_id: fx.fixture.id, model, made_at: new Date(now).toISOString(), kickoff: new Date(fx.fixture.date).toISOString(),
          league_id: fx.league.id, league_name: String(fx.league.name || "").slice(0, 80), season: fx.league.season,
          home_id: home.id, home_name: String(home.name).slice(0, 80), away_id: away.id, away_name: String(away.name).slice(0, 80),
          prediction: shown, matrix, probs: exact, inputs: { source: id, basis: prediction.basis }, note: "Based on recent results only.",
        });
      }
    }
    if (only) {
      const got = await predictWithAI(rows, { now, deadline, stats });
      out.predicted += got.saved.length;
      if (got.error) out.writeError = got.error;
      continue;
    }
    try {
      if (rows.length) await sb("/rest/v1/predictions?on_conflict=fixture_id,model", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=minimal" }, body: rows });
      const primary = rows.filter((r) => r.model === MODEL_VERSION).length;
      out.predicted += primary;
      out.shadow += rows.length - primary;
    } catch (e) { out.writeError = String(e?.message || e).slice(0, 160); }
  }
  return out;
}
