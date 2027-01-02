// Job 2: grade finished matches.
import { providerSettings, providerOrder, SECONDARY } from "../_providers.js";
import { sb } from "../_admin.js";
import { gradeOne } from "../../src/predictions/metrics.js";
import { q } from "../_query.js";
import { gradeHalf } from "../../src/predictions/halves.js";
import { makeBudget, football } from "./football.js";
import { inBatches } from "./predict.js";

const FINISHED = "FT-AET-PEN";
const BACKUP_IDS = 2_000_000_000; // backup providers' match ids start here
const DAY = 86400000;
const utcDate = (ms) => new Date(ms).toISOString().slice(0, 10);

// ---------------------------------------------------------------------------
// Backup grading. The other providers have their own match ids, so a match is paired by both team names and a
// kick-off within three hours, and only when exactly one of their matches fits.
// ---------------------------------------------------------------------------
const FILLER = new Set(["fc", "cf", "afc", "sc", "ac", "the", "club"]);
const SQUAD = /^(w|women|ladies|ii|iii|b|reserves|u\d\d)$/; // a different side of the same club
export const words = (name) => String(name || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && !FILLER.has(w));
const sameName = (a, b) => a.length > 0 && a.join(" ") === b.join(" ");
const closeName = (a, b) => {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length > 0 && short.every((w) => long.includes(w)) && long.every((w) => short.includes(w) || !SQUAD.test(w));
};
export function matchBackup(row, list) {
  const home = words(row.home_name), away = words(row.away_name), at = Date.parse(row.kickoff);
  const hits = list.filter((fx) => {
    const h = words(fx.teams?.home?.name), a = words(fx.teams?.away?.name);
    return Math.abs(Date.parse(fx.fixture?.date) - at) <= 3 * 3600000 && closeName(home, h) && closeName(away, a) && (sameName(home, h) || sameName(away, a));
  });
  return hits.length === 1 ? hits[0] : null;
}

async function gradeFromBackups(byDate, done, save, summary) {
  const settings = await providerSettings();
  const sources = providerOrder(settings).filter((id) => SECONDARY[id]);
  const deadline = Date.now() + 90000; // the function itself is stopped at 300 s
  // Newest days first: the backup services are least likely to still list old ones.
  for (const [date, rows] of [...byDate.entries()].sort().reverse()) {
    for (const id of sources) {
      const open = rows.filter((r) => !done.has(Number(r.fixture_id)));
      if (!open.length || Date.now() > deadline) break;
      let list;
      try { list = (await SECONDARY[id]("fixtures", new URLSearchParams({ date }), { allowEmpty: false }))?.body; } catch { list = null; }
      if (!list) { (summary.noList ||= []).push(`${id} ${date}`); continue; } // shown in the admin message
      // "FT" only: after extra time or penalties these services don't give the 90-minute score.
      const finished = (list || []).filter((fx) => fx.fixture?.status?.short === "FT");
      // Ten at a time: one by one, a few hundred rows can outlast the function's 60 seconds.
      await inBatches(open, 10, async (row) => {
        const score = matchBackup(row, finished)?.score, ft = score?.fulltime;
        if (!Number.isFinite(ft?.home) || !Number.isFinite(ft?.away)) return;
        await save(row, ft.home, ft.away, score.halftime);
        summary.fromBackup = (summary.fromBackup || 0) + 1;
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Job 2: grade finished matches (90-minute result; extra time and penalties don't count)
// ---------------------------------------------------------------------------
export async function runGrade({ now = Date.now() } = {}) {
  const summary = { job: "grade", pending: 0, graded: 0, voided: 0, callsUsed: 0 };
  const pending = await sb(`/rest/v1/predictions?status=eq.pending&kickoff=lt.${q.iso(now - 2 * 3600000)}&select=fixture_id,model,kickoff,home_name,away_name,probs,matrix,prediction&order=kickoff.desc&limit=1000`);
  summary.pending = pending?.length || 0;
  summary.matches = new Set((pending || []).map((r) => Number(r.fixture_id))).size; // one row per model, several rows per match
  summary.gradedMatches = 0;
  if (!summary.pending) return summary;

  let budget;
  try { budget = await makeBudget({ job: "grade" }); }
  catch (e) { if (e?.status !== 503) throw e; budget = { spent: 0, plan: "", noKey: true }; } // the backups can still grade
  const byDate = new Map();
  for (const row of pending) {
    const d = utcDate(new Date(row.kickoff).getTime());
    if (!byDate.has(d)) byDate.set(d, []);
    byDate.get(d).push(row);
  }
  const patch = async (row, body) =>
    sb(`/rest/v1/predictions?fixture_id=eq.${q.int(row.fixture_id)}&model=eq.${q.word(row.model)}&status=eq.pending`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body });

  const done = new Set(); // fixture ids settled in this run
  const save = async (row, h, a, ht) => {
    // Half time is kept inside `grade`, so no new column is needed. A match without it is graded as before.
    const half = gradeHalf(row.matrix, row.prediction?.half, ht?.home, ht?.away, h, a);
    await patch(row, { status: "graded", home_goals: h, away_goals: a, graded_at: new Date(now).toISOString(), grade: { ...gradeOne({ probs: row.probs, matrix: row.matrix }, h, a), ...(half && { half }) } });
    if (half) summary.gradedHalves = (summary.gradedHalves || 0) + 1;
    summary.graded++;
    if (!done.has(Number(row.fixture_id))) summary.gradedMatches++;
    done.add(Number(row.fixture_id));
  };

  for (const [date, all] of [...byDate.entries()].sort().reverse()) {
    const rows = all.filter((r) => Number(r.fixture_id) < BACKUP_IDS); // API-Football only knows its own ids
    if (budget.noKey || !rows.length) continue;
    // A free plan refuses the id lookup, and only reads dates from yesterday on: older ones are left to the backups.
    const free = /free/i.test(budget.plan || "");
    if (free && date < utcDate(now - DAY)) continue;
    const data = await football(budget, "fixtures", { date, timezone: "UTC", status: FINISHED });
    let finished, answered = null; // answered: ids really looked up (null = the whole day)
    if (data) finished = new Map((data.response || []).map((fx) => [fx.fixture?.id, fx]));
    else if (!free && budget.lastError?.kind === "plan") {
      // This plan cannot list that date (old dates are often outside it): ask for the matches by id instead, 20 per request.
      finished = new Map();
      answered = new Set();
      const ids = [...new Set(rows.map((r) => Number(r.fixture_id)))];
      for (let i = 0; i < ids.length; i += 20) {
        const part = await football(budget, "fixtures", { ids: ids.slice(i, i + 20).join("-") });
        if (!part) break;
        for (const id of ids.slice(i, i + 20)) answered.add(id);
        for (const fx of part.response || []) if (["FT", "AET", "PEN"].includes(fx.fixture?.status?.short)) finished.set(fx.fixture?.id, fx); // only finished matches count
      }
      if (!answered.size) continue;
    } else continue; // out of budget or API trouble: try again on the next run
    // Each match now has a row per model, so there are more rows to write: ten at a time.
    await inBatches(rows, 10, async (row) => {
      const fx = finished.get(Number(row.fixture_id));
      const ft = fx?.score?.fulltime;
      const h = ft?.home ?? fx?.goals?.home, a = ft?.away ?? fx?.goals?.away;
      if (fx && Number.isFinite(h) && Number.isFinite(a)) {
        await save(row, h, a, fx.score?.halftime);
      } else if ((!answered || answered.has(Number(row.fixture_id))) && now - new Date(row.kickoff).getTime() > 7 * DAY) {
        // Postponed or abandoned and still unplayed after a week: leave it out of the accuracy figures.
        await patch(row, { status: "void", graded_at: new Date(now).toISOString() });
        summary.voided++;
        done.add(Number(row.fixture_id));
      }
    });
  }
  await gradeFromBackups(byDate, done, save, summary);
  // A match nobody has a result for after two weeks is left out, so it can't clog the queue. That is a backup match,
  // or on a free plan any match: such a plan can no longer look up a date that old.
  const freePlan = /free/i.test(budget.plan || "");
  for (const row of pending) {
    if ((Number(row.fixture_id) < BACKUP_IDS && !freePlan) || done.has(Number(row.fixture_id)) || now - new Date(row.kickoff).getTime() <= 14 * DAY) continue;
    await patch(row, { status: "void", graded_at: new Date(now).toISOString() });
    summary.voided++;
  }
  summary.callsUsed = budget.spent;
  if (!summary.graded && (budget.statusError || budget.lastError || summary.noList)) summary.reason = [budget.statusError && `API-Football status check: ${budget.statusError}`, budget.lastError?.text, summary.noList && `no match list from: ${summary.noList.join(", ")}`].filter(Boolean).join("; ");
  return summary;
}
