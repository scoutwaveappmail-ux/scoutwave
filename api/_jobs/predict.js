// Job 1: record predictions.
import { thirdEye, lowerConfidence } from "../../src/predictions/thirdEye.js";
import { env, sb } from "../_admin.js";
import { tableFor, MODEL_VERSION } from "../../src/predictions/model.js";
import { ALL_MODELS, AI_MODEL, deepseekOnly } from "../_models.js";
import { aiMode, predictWithAI } from "./aiPredict.js";
import { gatherStats } from "./aiStats.js";
import { matchesFrom } from "../../src/predictions/ratings.js";
import { q } from "../_query.js";
import { leaguePriority } from "../../src/predictions/tiers.js";
import { predictFromBackups } from "../_backupPredict.js";
import { makeBudget, storedGet, storedPut, football, rowsFromPredictions } from "./football.js";
import { parseOdds, marketProbs, valueAnalysis } from "./odds.js";
import { explain } from "./notes.js";
import { matchBackup } from "./grade.js";

const FINISHED = "FT-AET-PEN";
const DAY = 86400000;
const num = (name, fallback) => { const v = Number(env(name)); return Number.isFinite(v) && env(name) !== "" ? v : fallback; };
const utcDate = (ms) => new Date(ms).toISOString().slice(0, 10);

// ---------------------------------------------------------------------------
// Job 1: predict the next PREDICT_DAYS days of fixtures, counting today (default 8: today and the 7 days after it)
//
// Where the football API requests go, in this order of importance:
//   1. The list of not-started matches per day, nearest day first. (Days further out are remembered for
//      PREDICT_LIST_CACHE_MINUTES, default 12 h, and at most about 40% of the budget goes on lists.)
//   2. One league table per competition. It unlocks the current model for EVERY match of that league, so
//      one request can cover many matches. Competitions are ranked by how many matches they hold, weighted
//      towards the ones that kick off soonest.
//   3. Only when requests are spare after every competition has its table: the season's results (for the
//      ratings-v3 comparison model) and, if PREDICT_ODDS=1, bookmaker odds.
// Each competition is saved as soon as it is done, so a timeout or an empty quota loses nothing; whatever is
// left is picked up by the next run.
// ---------------------------------------------------------------------------
export async function inBatches(items, size, fn) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  return out;
}

export async function runPredict({ now = Date.now() } = {}) {
  const deadline = Date.now() + 45000;
  let main = null, failure = null;
  try { main = await predictFromApiFootball({ now }); }
  catch (e) { if (e?.status !== 503) throw e; failure = e; } // no API-Football key
  // Fall back to the other providers unless this run recorded something or nothing was left to record.
  // The other providers always run too: they list matches API-Football misses or could not predict.
  const recorded = !!(main?.fixtures && (main.predicted || main.shadow || main.already >= main.fixtures));
  // A backup failure must not turn a run that already saved matches into a failed one.
  const backup = await predictFromBackups({ now, deadline, storedGet, storedPut, match: matchBackup }).catch((e) => { if (!recorded) throw e; return { source: null }; });
  if (!backup.source) { if (failure) throw failure; return explainNothing(main); }
  if (recorded) return { ...main, predicted: main.predicted + backup.predicted, shadow: main.shadow + backup.shadow, backup: { ...backup, extra: true } };
  return explainNothing({ ...(main || { job: "predict", model: MODEL_VERSION }), skipped: undefined, fixtures: backup.fixtures, predicted: backup.predicted, shadow: backup.shadow, backup });
}

// Is there anything left for a later run to do? Anything unread, refused or unsaved means "not done".
export function runComplete(s) {
  if (!s || s.skipped) return false;
  const b = s.backup?.extra ? null : s.backup; // gap filling doesn't decide whether the main run is done
  if (b) return b.fixtures > 0 && !b.writeError && !(b.thin && b.daysRead < b.historyDays);
  return s.fixtures > 0 && s.daysReached >= Math.min(2, s.days) && !s.uncovered && !s.writeErrors && !s.leaguesSkipped && !s.apiErrors && !s.stoppedForQuota;
}

// The scheduled job runs every hour. Once tomorrow is done it costs nothing for the next few hours;
// until then (or if a run failed) the next hour tries again. New fixtures are picked up after the pause.
export async function runScheduledPredict({ now = Date.now(), run = runPredict } = {}) {
  const tomorrow = utcDate(now + DAY), key = `flag:predict-done:${tomorrow}`;
  // DeepSeek covers three days at a time, so once a run is complete the next one waits three days (less two hours
  // of slack, so the daily schedule does not slip to a fourth day).
  const only = deepseekOnly();
  const pause = only ? 3 * 1440 - 120 : num("PREDICT_RECHECK_MINUTES", 360);
  const cycle = only ? "flag:predict-cycle" : key;
  if (await storedGet(cycle, pause)) return { job: "predict", skipped: `${only ? "the current 3-day predictions" : `predictions up to ${tomorrow}`} are already done` };
  const summary = await run({ now });
  if (runComplete(summary)) await storedPut(cycle, { at: new Date(now).toISOString() }, pause);
  return summary;
}

// A run that records nothing always says why, in the dashboard's words.
export function explainNothing(s) {
  if (!s || s.predicted || s.skipped) return s;
  const n = (count, one, many = one + "es") => `${count} ${count === 1 ? one : many}`;
  const b = s.backup, why = [];
  const already = b ? b.already : s.already, writeError = b ? b.writeError : s.writeError;
  if (!s.fixtures) why.push("no upcoming matches were listed");
  if (already) why.push(`${n(already, "match")} already recorded`);
  if (writeError) why.push(`saving to the database failed (${writeError})`);
  if (b?.thin) why.push(`${n(b.thin, "match")} had too few recent results (${n(b.daysRead, "past day", "past days")} read${b.daysRead < b.historyDays ? " so far; run it again to read more" : ""})`);
  if (!b && s.noTable) why.push(`${n(s.noTable, "match")} had no usable team figures`);
  if (!b && s.leaguesSkipped) why.push(`${n(s.leaguesSkipped, "competition", "competitions")} could not be read`);
  const api = !b && Object.values(s.apiErrors || {})[0];
  if (api) why.push(`API-Football said: ${api.message}`);
  s.why = why.join("; ") || (s.uncovered ? `${n(s.uncovered, "match")} left for the next run (request or time limit)` : "no match could be predicted");
  s.failed = !(already && already >= s.fixtures);
  return s;
}

async function predictFromApiFootball({ now }) {
  const started = Date.now();
  const timeLimit = Math.max(5000, num("PREDICT_TIME_BUDGET_MS", 45000)); // Vercel stops the job at 60 s (vercel.json)
  const overTime = (margin = 0) => Date.now() - started > timeLimit - margin;
  const budget = await makeBudget();
  const source = (env("PREDICT_SOURCE") || "auto").toLowerCase(); // auto | table | match
  // A free football data plan cannot read the current season's league tables, and only sees today and tomorrow.
  // The plan name comes with the free status check, so such a plan is never sent a request it can only refuse.
  const freePlan = /free/i.test(budget.plan || "") && source !== "table";
  const asked = Math.max(1, Math.min(14, Math.floor(num("PREDICT_DAYS", deepseekOnly() ? 3 : 8))));
  const first = deepseekOnly() ? 1 : 0; // 1 = start from tomorrow
  const days = freePlan ? Math.min(asked, 2 - first) : asked;
  const summary = { job: "predict", model: MODEL_VERSION, days, budget: budget.calls, reserve: budget.reserve, quotaLeft: budget.quotaLeft, dailyLimit: budget.dailyLimit, keptFree: budget.keptFree, plan: budget.plan || null, fixtures: 0, predicted: 0, shadow: 0, noTable: 0, already: 0, uncovered: 0, odds: 0, notes: 0, leaguesSkipped: 0, writeErrors: 0, callsUsed: 0 };

  const BLOCKED = "flag:tables-blocked"; // remembered for 12 hours, then tables are tried again (the plan may have changed)
  const ai = aiMode();
  const only = deepseekOnly();
  const models = only ? [{ model: AI_MODEL }] : ALL_MODELS;
  const primaryModel = only ? AI_MODEL : MODEL_VERSION;
  if (only && ai === "off") summary.aiError = "DEEPSEEK_API_KEY is not set";
  let mode = source === "match" ? "match" : "table";
  if (source === "auto" && (freePlan || (await storedGet(BLOCKED, 720)))) mode = "match";
  // The ratings comparison model needs a whole season of results: not available per match, so it is only
  // wanted when league tables are read, and a match is not "unfinished" just because that model is missing.
  let ratingsOn = env("PREDICT_RATINGS") !== "0" && mode === "table";

  const wanted = new Set(env("PREDICT_LEAGUES").split(",").map((s) => Number(s.trim())).filter(Boolean));
  const fixtures = [];
  // Days past the third are only bought when requests are plentiful (a tenth of the run), so a small allowance goes on picks.
  const listAllowance = Math.max(1, Math.min(days, Math.ceil(budget.calls * 0.4), Math.max(3, Math.floor(budget.calls * 0.1))));
  const listCache = Math.max(0, num("PREDICT_LIST_CACHE_MINUTES", 720));
  for (let i = 0; i < days; i++) {
    const date = utcDate(now + (i + first) * DAY);
    const allowed = budget.spent < listAllowance; // past its share, a day list can still come from a saved copy (free) but is not bought
    const data = await football(allowed ? budget : { calls: 0, spent: 0 }, "fixtures", { date, timezone: "UTC", status: "NS" }, "cron", i >= 2 ? { cacheMinutes: listCache } : {});
    if (!data && allowed && budget.lastError?.kind === "plan") { summary.daysNote = `Only ${i} day${i === 1 ? "" : "s"} ahead can be read with this football data plan`; delete budget.errorLog?.fixtures; break; } // later dates would be refused too; handled, so not reported as a failure
    if (data) summary.daysReached = i + 1;
    for (const fx of data?.response || []) {
      const kickoff = new Date(fx.fixture?.date).getTime();
      // Only genuine pre-match predictions: at least 10 minutes before kick-off.
      if (!Number.isFinite(kickoff) || kickoff < now + 10 * 60000) continue;
      if (wanted.size && !wanted.has(fx.league?.id)) continue;
      if (!fx.league?.id || !fx.league?.season || !fx.teams?.home?.id || !fx.teams?.away?.id) continue;
      if (!fixtures.some((f) => f.fixture.id === fx.fixture.id)) fixtures.push(fx);
    }
  }
  summary.fixtures = fixtures.length;
  if (freePlan && asked > days) summary.daysNote = first ? "Free football data plan: tomorrow only" : "Free football data plan: today and tomorrow";
  const finish = () => {
    summary.callsUsed = budget.spent;
    if (budget.stoppedForQuota) summary.stoppedForQuota = true;
    const log = budget.errorLog || {};
    if (Object.keys(log).length) summary.apiErrors = Object.fromEntries(Object.entries(log).map(([k, v]) => [k, { count: v.count, kind: v.kind, message: v.message }]));
    if (!summary.predicted && !summary.shadow) {
      const first = Object.entries(log).sort((a, b) => b[1].count - a[1].count)[0];
      if (budget.quotaLeft === null && budget.lastError) summary.skipped = `API-Football did not give the request balance (${budget.statusError}) and the test request failed: ${budget.lastError.text}`;
      else if (budget.calls === 0) summary.skipped = `no football API requests to spare today (${budget.keptFree + budget.reserve} are kept free for the app); only saved data could be used`;
      else if (first) summary.skipped = `the football data service refused ${first[1].count} "${first[0]}" request${first[1].count === 1 ? "" : "s"}: ${first[1].message}`;
    }
    return summary;
  };
  if (!fixtures.length) return finish();

  // Skip what is already recorded, model by model (a fixture may have the old model's row but not the new one's).
  const ids = fixtures.map((f) => f.fixture.id);
  const have = new Map(models.map((m) => [m.model, new Set()]));
  const lookups = [];
  for (const { model } of models) for (let i = 0; i < ids.length; i += 150) lookups.push([model, ids.slice(i, i + 150)]);
  await inBatches(lookups, 6, async ([model, chunk]) => {
    const rows = await sb(`/rest/v1/predictions?model=eq.${q.word(model)}&fixture_id=in.(${q.ints(chunk)})&select=fixture_id`);
    for (const r of rows || []) have.get(model).add(Number(r.fixture_id));
  });
  // A match a backup provider already recorded has that provider's id: recognise it by teams and kick-off time.
  const others = (await sb(`/rest/v1/predictions?inputs->>source=not.is.null&${only ? `model=eq.${q.word(AI_MODEL)}&` : ""}kickoff=gte.${q.iso(now)}&kickoff=lt.${q.iso(now + (days + first) * DAY)}&select=fixture_id,kickoff,home_name,away_name&limit=1000`)) || [];
  const asList = others.map((r) => ({ fixture: { id: r.fixture_id, date: r.kickoff }, teams: { home: { name: r.home_name }, away: { name: r.away_name } } }));
  const elsewhere = new Set(asList.length ? fixtures.filter((f) => matchBackup({ home_name: f.teams.home.name, away_name: f.teams.away.name, kickoff: f.fixture.date }, asList.filter((o) => Number(o.fixture.id) !== f.fixture.id))).map((f) => f.fixture.id) : []);
  const lacking = (fx) => elsewhere.has(fx.fixture.id) ? [] : models.filter((m) => !have.get(m.model).has(fx.fixture.id) && (ratingsOn || !m.needsMatches));
  const todo = fixtures.filter((f) => lacking(f).length);
  summary.already = fixtures.length - todo.length;

  // Rank competitions: top leagues first; within a league level, most matches first, soonest kick-offs counting most (a match tomorrow is worth more than one in 6 days,
  // because the later one will be seen again by tomorrow's run).
  const leagues = new Map();
  for (const fx of todo) {
    const key = `${fx.league.id}:${fx.league.season}`;
    if (!leagues.has(key)) leagues.set(key, { id: fx.league.id, name: fx.league.name, season: fx.league.season, fixtures: [], score: 0 });
    const lg = leagues.get(key);
    lg.fixtures.push(fx);
    lg.score += 1 / (1 + Math.max(0, Math.floor((new Date(fx.fixture.date).getTime() - now) / DAY)));
  }
  // Top leagues first, then lower ones (src/predictions/tiers.js); inside a tier, as before: soonest and biggest first.
  const boost = env("PREDICT_PRIORITY").split(",").map((v) => Number(v.trim())).filter(Boolean);
  const ordered = [...leagues.values()].sort((a, b) => leaguePriority(a, boost) - leaguePriority(b, boost) || b.score - a.score || b.fixtures.length - a.fixtures.length);
  const wantOdds = env("PREDICT_ODDS") === "1";
  const saved = [];                     // rows that really reached the database, for the notes
  // Matches whose teams have too few games for a pick. Remembered for 12 hours so hourly runs don't pay to ask again.
  const NO_FIGURES = "flag:no-figures";
  const noFigures = new Set((await storedGet(NO_FIGURES, 720))?.ids || []);
  const rejected = new Set();
  let waitingForTable = ordered.length; // competitions that have not had their table yet
  // A request beyond the tables is only spent if every competition still waiting for its table can still get one.
  const spare = () => budget.calls - budget.spent > waitingForTable;

  const doneLeagues = new Set();
  let tablesRead = 0;

  // Turn one fixture + the team rows that cover it into prediction rows (one per model still missing).
  const makeRows = (fx, table, matches, odds, rows, benchmarks) => {
    const homeId = fx.teams.home.id, awayId = fx.teams.away.id;
    // The last five results ("WDLWW", newest last) come with each team's row: free recent form.
    const formOf = (id) => String(table?.find((r) => r.team?.id === id)?.form || "").toUpperCase().replace(/[^WDL]/g, "").split("");
    const form = { home: formOf(homeId), away: formOf(awayId) };
    for (const { model, predict, needsMatches } of lacking(fx)) {
      const primary = model === MODEL_VERSION;
      if (needsMatches && !matches) continue; // no season results this run: try again next run
      const prediction = predict({ homeId, awayId, rows: table, form, matches, now });
      // No current forecast means no comparison rows either: the app would show one of them as the pick.
      if (!prediction) { if (primary) { summary.noTable++; rejected.add(fx.fixture.id); break; } continue; }
      const { matrix, exact, ...shown } = prediction;
      shown.fixtureId = fx.fixture.id;
      const eye = primary ? thirdEye({ pick: shown.pick, homeId, awayId, rows: table, form, matches, now }) : null;
      if (eye) {
        shown.thirdEye = eye;
        if (eye.verdict === "caution") shown.confidence = lowerConfidence(shown.confidence);
      }
      const row = {
        fixture_id: fx.fixture.id, model, made_at: new Date(now).toISOString(), kickoff: new Date(fx.fixture.date).toISOString(),
        league_id: fx.league.id, league_name: String(fx.league.name || "").slice(0, 80), season: fx.league.season,
        home_id: homeId, home_name: String(fx.teams.home.name || "").slice(0, 80), away_id: awayId, away_name: String(fx.teams.away.name || "").slice(0, 80),
        prediction: shown, matrix, probs: exact,
        inputs: { form: { home: form.home.join(""), away: form.away.join("") }, basis: prediction.basis, drivers: prediction.drivers },
        analysis: primary && odds ? valueAnalysis(exact, odds) : null,
      };
      rows.push(row);
      if (primary && odds) benchmarks.push({ fixture_id: fx.fixture.id, source: "market", made_at: row.made_at, late: false, probs: marketProbs(odds), odds });
    }
  };

  // Never overwrite: the first prediction for a fixture and model is the one that is graded. Saved as soon as it is made.
  const saveRows = async (rows, benchmarks, covers) => {
    try {
      for (let i = 0; i < rows.length; i += 100) {
        await sb("/rest/v1/predictions?on_conflict=fixture_id,model", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=minimal" }, body: rows.slice(i, i + 100) });
      }
      if (benchmarks.length) {
        await sb("/rest/v1/prediction_benchmarks?on_conflict=fixture_id,source", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=minimal" }, body: benchmarks });
        summary.odds += benchmarks.length;
      }
      saved.push(...rows);
      for (const r of rows) have.get(r.model)?.add(r.fixture_id);
      const primaryRows = rows.filter((r) => r.model === MODEL_VERSION).length;
      summary.predicted += primaryRows; summary.shadow += rows.length - primaryRows;
      return true;
    } catch (e) { summary.writeErrors++; summary.writeError = String(e?.message || e).slice(0, 160); summary.uncovered += covers; return false; }
  };

  // Mode 1, one request per competition: the league table covers every match of that league.
  const doLeague = async (lg) => {
    if (overTime()) { waitingForTable--; summary.leaguesSkipped++; summary.uncovered += lg.fixtures.length; return "time"; }
    const standings = await football(budget, "standings", { league: lg.id, season: lg.season });
    waitingForTable--;
    // This plan cannot read league tables: not a failure of this competition, so don't count it; the caller switches mode.
    if (!standings && !tablesRead && source !== "table" && budget.errorLog?.standings?.kind === "plan") return "denied";
    if (!standings) { summary.leaguesSkipped++; summary.uncovered += lg.fixtures.length; return "nodata"; }
    tablesRead++;

    // Season results for the ratings model: only if something still needs them and requests are spare.
    let matches = null;
    if (ratingsOn && lg.fixtures.some((fx) => lacking(fx).some((m) => m.needsMatches))) {
      // A saved copy is free, so look for it even when nothing is spare; only a fresh request needs spare budget.
      const done = await football(spare() ? budget : { calls: 0, spent: 0 }, "fixtures", { league: lg.id, season: lg.season, status: FINISHED });
      matches = done ? matchesFrom(done.response) : null;
    }

    const oddsByFixture = new Map();
    if (wantOdds) {
      for (const date of [...new Set(lg.fixtures.map((f) => utcDate(new Date(f.fixture.date).getTime())))]) {
        for (let page = 1; page <= 3 && spare(); page++) {
          const data = await football(budget, "odds", { league: lg.id, season: lg.season, date, bookmaker: env("PREDICT_ODDS_BOOKMAKER") || "8", page });
          for (const item of data?.response || []) { const parsed = parseOdds(item); if (parsed) oddsByFixture.set(item.fixture?.id, parsed); }
          if (!data || page >= (data.paging?.total || 1)) break;
        }
      }
    }
    const rows = [], benchmarks = [];
    for (const fx of lg.fixtures) makeRows(fx, tableFor(standings.response, fx.teams.home.id, fx.teams.away.id), matches, oddsByFixture.get(fx.fixture.id) || null, rows, benchmarks);
    await saveRows(rows, benchmarks, lg.fixtures.length);
    doneLeagues.add(`${lg.id}:${lg.season}`);
    return "saved";
  };

  // Mode 2, one request per match: for football data plans that cannot read league tables. The per-match answer
  // carries each team's season goals for and against, which is all the model reads. Soonest matches first, so
  // with 19 requests left the 18 nearest matches are predicted.
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const rateWait = Math.max(0, num("PREDICT_RATE_WAIT_MS", 7000)); // free football data plans allow about 10 requests a minute
  const doMatches = async (pool) => {
    const inPool = new Set(pool);
    let refused = 0, empty = 0, done = 0, stop = false;
    // One competition at a time, top leagues first. A match is predicted only once its whole competition has been read,
    // so every match of a league is judged against the same league averages (not against whichever teams happened to
    // be read before it). Long competitions are saved every 30 matches, by which point most of their teams are known.
    for (const lg of ordered) {
      if (stop) break;
      const mine = lg.fixtures.filter((fx) => inPool.has(fx)).sort((a, b) => new Date(a.fixture.date) - new Date(b.fixture.date));
      if (!mine.length) continue;
      const teams = new Map(); // team id -> that team's row, built up as this competition's matches are read
      let waiting = [];
      const flush = async () => {
        if (!waiting.length) return;
        const rows = [], benchmarks = [];
        for (const fx of waiting) { makeRows(fx, [...teams.values()], null, null, rows, benchmarks); }
        const covers = waiting.length; waiting = [];
        await saveRows(rows, benchmarks, covers);
      };
      for (const fx of mine) {
        if (overTime(3000)) { stop = true; break; }
        const canBuy = budget.spent < budget.calls; // without budget, only saved copies (free) are used
        if (canBuy && budget.minuteLeft === 0 && !overTime(10000)) await sleep(rateWait); // this minute's allowance is used: wait it out rather than be refused
        let data = await football(budget, "predictions", { fixture: fx.fixture.id }, "cron", { cacheMinutes: 360 });
        if (!data && !canBuy) continue;
        if (!data && budget.lastError?.kind === "rate" && !overTime(10000)) { await sleep(rateWait); data = await football(budget, "predictions", { fixture: fx.fixture.id }, "cron", { cacheMinutes: 360 }); }
        if (!data) {
          // Two refusals in a row for the same plan reason: stop, don't burn the rest of the allowance.
          if (budget.lastError?.kind === "plan" || budget.lastError?.kind === "key" || budget.lastError?.kind === "quota") { if (++refused >= 2 || budget.stoppedForQuota) { stop = true; break; } } else if (++empty >= 5) { stop = true; break; }
          continue;
        }
        refused = 0; empty = 0;
        for (const r of rowsFromPredictions(data.response?.[0])) teams.set(r.team.id, r);
        done++; waiting.push(fx); rejected.delete(fx.fixture.id);
        if (waiting.length >= 30) await flush();
      }
      await flush();
    }
    summary.matchesRead = (summary.matchesRead || 0) + done;
    summary.uncovered += Math.max(0, pool.length - done);
  };
  if (mode === "table" && !only && ai !== "all") {
    // Ask the first competition alone: if the plan cannot read tables, only one request is spent finding out.
    const [probe, ...rest] = ordered;
    let outcome = probe ? await doLeague(probe) : "saved";
    for (let i = 0; outcome !== "denied" && i < rest.length; i += 3) {
      if (!tablesRead && (budget.errorLog?.standings?.count || 0) >= 3) { outcome = "denied"; break; } // three refusals and no table at all
      await Promise.all(rest.slice(i, i + 3).map(doLeague));
    }
    if (outcome === "denied" && source === "auto") { delete budget.errorLog?.standings; mode = "match"; ratingsOn = false; await storedPut(BLOCKED, { at: new Date(now).toISOString() }, 720); }
  }
  summary.mode = mode;
  // Match by match, the next three days are finished (top competitions first) before anything further ahead,
  // so a short allowance never goes on next week while tomorrow is still waiting.
  const nearestFirst = async (pool) => {
    const soon = (fx) => new Date(fx.fixture.date).getTime() < now + 3 * DAY;
    const near = pool.filter(soon), later = pool.filter((fx) => !soon(fx));
    if (near.length) await doMatches(near);
    if (later.length) await doMatches(later);
  };
  const unrecorded = (fx) => !elsewhere.has(fx.fixture.id) && !have.get(primaryModel).has(fx.fixture.id);
  if (only || ai === "all") { /* DeepSeek below does the picking */ }
  else if (mode === "match") await nearestFirst(todo.filter((fx) => lacking(fx).length && !noFigures.has(fx.fixture.id)));
  else if (source === "auto") {
    // Second pass: whatever the league tables did not cover (cups, a missing or unreadable table) is asked for match by match.
    const left = todo.filter((fx) => unrecorded(fx) && !noFigures.has(fx.fixture.id));
    if (left.length) { ratingsOn = false; await nearestFirst(left); }
  }

  // DeepSeek: every match still without a pick ("gaps"), or every match ("all").
  const shownModels = only ? [AI_MODEL] : [MODEL_VERSION, AI_MODEL];
  if (ai !== "off") {
    try {
      const done = new Set();
      for (let i = 0; i < ids.length; i += 150) {
        const rows = await sb(`/rest/v1/predictions?model=eq.${q.word(AI_MODEL)}&fixture_id=in.(${q.ints(ids.slice(i, i + 150))})&select=fixture_id`);
        for (const r of rows || []) done.add(Number(r.fixture_id));
      }
      const pool = fixtures.filter((fx) => !done.has(fx.fixture.id) && unrecorded(fx));
      if (pool.length) {
        const { stats, ready } = only ? await gatherStats(pool, { budget, overTime, now }) : { stats: new Map(), ready: pool };
        summary.withStats = ready.filter((fx) => stats.has(fx.fixture.id)).length;
        const got = await predictWithAI(ready, { now, stats, deadline: started + Math.max(timeLimit, 52000) });
        summary.ai = got.saved.length;
        summary.predicted += got.saved.length;
        if (got.error) summary.aiError = got.error;
      }
    } catch (e) { summary.aiError = String(e?.message || e).slice(0, 160); }
  }

  // Check again against the database itself: which listed matches still have no prediction?
  try {
    const found = new Set();
    for (let i = 0; i < ids.length; i += 150) {
      const rows = await sb(`/rest/v1/predictions?model=in.(${q.words(!only && ai === "off" ? [MODEL_VERSION] : shownModels)})&fixture_id=in.(${q.ints(ids.slice(i, i + 150))})&select=fixture_id`);
      for (const r of rows || []) found.add(Number(r.fixture_id));
    }
    const missing = fixtures.filter((fx) => !found.has(fx.fixture.id) && !elsewhere.has(fx.fixture.id));
    for (const fx of missing) if (rejected.has(fx.fixture.id)) noFigures.add(fx.fixture.id);
    summary.missing = missing.length;
    summary.tooFewGames = missing.filter((fx) => noFigures.has(fx.fixture.id)).length;
    summary.uncovered = summary.missing - summary.tooFewGames;
    if (!summary.uncovered) summary.leaguesSkipped = 0; // the second pass made up for them
    if (rejected.size) await storedPut(NO_FIGURES, { ids: [...noFigures].slice(-2000) }, 720);
  } catch { /* the check is extra: the figures counted while saving stand */ }

  // Optional plain-language notes, most confident matches first, capped. They are added to rows already saved,
  // and skipped when the run is close to its time limit.
  const maxNotes = 10; // DeepSeek notes per run, set here rather than in the hosting settings
  if (maxNotes && env("DEEPSEEK_API_KEY")) {
    const rank = { high: 0, medium: 1, low: 2 };
    const chosen = saved.filter((r) => r.model === MODEL_VERSION).sort((a, b) => rank[a.prediction.confidence] - rank[b.prediction.confidence]).slice(0, maxNotes);
    for (let i = 0; i < chosen.length && !overTime(25000); i += 5) {
      await Promise.all(chosen.slice(i, i + 5).map(async (row) => {
        const note = await explain(row);
        if (!note) return;
        try {
          await sb(`/rest/v1/predictions?fixture_id=eq.${q.int(row.fixture_id)}&model=eq.${q.word(row.model)}&status=eq.pending`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: { note } });
          summary.notes++;
        } catch { /* a missing note is harmless */ }
      }));
    }
  }
  return finish();
}
