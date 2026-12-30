// The statistics DeepSeek is given for each match: team records and form, our own model's figures, and injuries.
import { tableFor, predictFromTable } from "../../src/predictions/model.js";
import { football, rowsFromPredictions } from "./football.js";
import { env } from "../_admin.js";
import { clean } from "./odds.js";

const side = (s) => s && { played: s.played, won: s.win, drawn: s.draw, lost: s.lose, scored: s.goals?.for, conceded: s.goals?.against };

export function statsFromRows(rows, homeId, awayId, now) {
  const find = (id) => rows?.find((r) => r?.team?.id === id);
  const home = find(homeId), away = find(awayId);
  if (!home || !away) return null;
  const team = (r) => ({ position: r.rank, form: String(r.form || "").slice(-5), overall: side(r.all), atHome: side(r.home), awayFromHome: side(r.away) });
  const form = { home: String(home.form || "").slice(-5).split(""), away: String(away.form || "").slice(-5).split("") };
  const model = predictFromTable({ homeId, awayId, rows, form, now });
  return { home: team(home), away: team(away), ...(model ? { model: { expectedGoals: model.xg, chances: model.probs } } : {}) };
}

// -> { stats: Map(fixture id -> statistics), ready: matches to ask about now }. A match whose statistics could not be
// asked for yet (time or request limit) waits for a later run, unless it kicks off within 36 hours.
export async function gatherStats(fixtures, { budget, overTime, now }) {
  const stats = new Map(), asked = new Set();
  const inOrder = [...fixtures].sort((a, b) => new Date(a.fixture.date) - new Date(b.fixture.date));
  const canBuy = () => budget.spent < budget.calls && !overTime(22000);

  // One league table covers every match of a competition.
  const leagues = new Map();
  for (const fx of inOrder) {
    const key = `${fx.league.id}:${fx.league.season}`;
    leagues.set(key, [...(leagues.get(key) || []), fx]);
  }
  for (const list of leagues.values()) {
    if (!canBuy() || budget.errorLog?.standings?.kind === "plan") break;
    const table = await football(budget, "standings", { league: list[0].league.id, season: list[0].league.season });
    if (!table) continue;
    for (const fx of list) {
      const found = statsFromRows(tableFor(table.response, fx.teams.home.id, fx.teams.away.id), fx.teams.home.id, fx.teams.away.id, now);
      if (found) stats.set(fx.fixture.id, found);
    }
  }

  // Cups and unreadable tables: one request per match.
  const wait = Number(env("PREDICT_RATE_WAIT_MS") || 7000);
  for (const fx of inOrder) {
    if (stats.has(fx.fixture.id)) continue;
    if (!canBuy()) break;
    if (budget.minuteLeft === 0) await new Promise((r) => setTimeout(r, wait));
    const data = await football(budget, "predictions", { fixture: fx.fixture.id }, "cron", { cacheMinutes: 360 });
    if (!data) continue;
    asked.add(fx.fixture.id);
    const found = statsFromRows(rowsFromPredictions(data.response?.[0]), fx.teams.home.id, fx.teams.away.id, now);
    if (found) stats.set(fx.fixture.id, found);
  }

  // Injuries and suspensions: one request per day covers all of that day's matches.
  const dates = [...new Set(inOrder.map((fx) => new Date(fx.fixture.date).toISOString().slice(0, 10)))];
  for (const date of dates) {
    if (!canBuy()) break;
    const data = await football(budget, "injuries", { date }, "cron", { cacheMinutes: 360 });
    for (const item of data?.response || []) {
      const fx = inOrder.find((f) => f.fixture.id === item.fixture?.id);
      if (!fx) continue;
      const which = item.team?.id === fx.teams.home.id ? "homeMissing" : "awayMissing";
      const entry = stats.get(fx.fixture.id) || {};
      (entry[which] ||= []).length < 8 && entry[which].push(`${clean(item.player?.name)} (${clean(item.player?.reason)})`);
      stats.set(fx.fixture.id, entry);
    }
  }

  const ready = inOrder.filter((fx) => stats.has(fx.fixture.id) || asked.has(fx.fixture.id) || new Date(fx.fixture.date).getTime() < now + 36 * 3600000);
  return { stats, ready };
}
