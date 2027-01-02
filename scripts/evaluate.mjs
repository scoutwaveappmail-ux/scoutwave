// Walk-forward comparison of the models on the same matches, each seeing only what was known before kick-off.
// Usage: node scripts/evaluate.mjs [--from 2024-07-01] files...
//   .json  saved API-Football /fixtures answers, ONE competition (pass several seasons)
//   .csv   football-data style: Division,MatchDate,HomeTeam,AwayTeam,FTHome,FTAway[,OddHome,OddDraw,OddAway,Over25,Under25]
import { readFileSync } from "node:fs";
import { matchesFrom, predictFromMatches } from "../src/predictions/ratings.js";
import { predictFromTable } from "../src/predictions/model.js";
import { predictFromHistory, MODEL_VERSION as V4 } from "../src/predictions/model-v4.js";
import { pool, poolBinary, reweightMatrix, probsOf } from "../src/predictions/blend.js";
import { tableFromResults } from "../api/_backupPredict.js";
import { gradeOne, summarizeGrades, alignScore } from "../src/predictions/metrics.js";

const args = process.argv.slice(2), at = args.indexOf("--from");
const from = at >= 0 ? Date.parse(args.splice(at, 2)[1]) : 0;
const leagues = new Map();
const add = (key, m) => (leagues.get(key) || leagues.set(key, []).get(key)).push(m);
const noVig = (o) => { if (!o.every((x) => x > 1)) return null; const t = o.reduce((s, x) => s + 1 / x, 0); return o.map((x) => 1 / x / t); };
for (const file of args) {
  const text = readFileSync(file, "utf8");
  if (file.endsWith(".json")) { const j = JSON.parse(text); matchesFrom(j.response || j).forEach((m) => add("json", m)); continue; }
  const [head, ...lines] = text.split(/\r?\n/);
  const col = Object.fromEntries(head.split(",").map((h, i) => [h, i]));
  for (const line of lines) {
    const f = line.split(","), n = (k) => (f[col[k]] ? Number(f[col[k]]) : NaN);
    const date = Date.parse(f[col.MatchDate]);
    if (!Number.isFinite(date) || !Number.isFinite(n("FTHome")) || !Number.isFinite(n("FTAway"))) continue;
    const m = noVig([n("OddHome"), n("OddDraw"), n("OddAway")]), o = noVig([n("Over25"), n("Under25")]);
    add(f[col.Division], { date, home: f[col.HomeTeam], away: f[col.AwayTeam], hg: n("FTHome"), ag: n("FTAway"), market: m && { home: m[0], draw: m[1], away: m[2] }, over: o?.[0] });
  }
}
// Seasons run July to June here. Calendar-year leagues are split mid-season, which only affects the table models.
const seasonOf = (d) => new Date(d).getUTCFullYear() - (new Date(d).getUTCMonth() < 6 ? 1 : 0);
const grades = {};
const record = (name, m, matrix, prediction) => {
  const probs = probsOf(matrix);
  const grade = gradeOne({ probs, matrix }, m.hg, m.ag);
  const shown = alignScore(prediction, matrix, "2027-01-02", NaN)?.likelyScore;
  const pick = prediction && alignScore(prediction, matrix, "2027-01-02", 0)?.likelyScore;
  const hit = (s) => (s ? s.home === m.hg && s.away === m.ag : null);
  (grades[name] ||= []).push({ ...grade, shownExact: hit(shown), pickExact: hit(pick) });
};
for (const all of leagues.values()) {
  all.sort((a, b) => a.date - b.date);
  let done = [], season = null, seasonStart = 0;
  for (let i = 0; i < all.length;) {
    const day = all[i].date, today = [];
    while (i < all.length && all[i].date === day) today.push(all[i++]);
    if (seasonOf(day) !== season) { season = seasonOf(day); seasonStart = done.length; }
    if (day >= from) {
      const now = done.length - seasonStart, current = done.slice(seasonStart);
      const rows = now ? tableFromResults(current.map((m) => ({ at: m.date, home: { id: m.home }, away: { id: m.away }, h: m.hg, a: m.ag }))) : [];
      const history = done.filter((m) => day - m.date <= 1100 * 86400000);
      for (const m of today) {
        const form = (id) => (rows.find((r) => r.team.id === id)?.form || "").split("");
        const v2 = predictFromTable({ homeId: m.home, awayId: m.away, rows, form: { home: form(m.home), away: form(m.away) } });
        const v4 = predictFromHistory({ homeId: m.home, awayId: m.away, history, now: day });
        const v3 = predictFromMatches({ homeId: m.home, awayId: m.away, matches: current, now: day });
        if (!v2 || !v3 || !v4) continue; // identical matches for every model
        record("poisson-v2", m, v2.matrix, v2);
        record("ratings-v3", m, v3.matrix, v3);
        record(V4, m, v4.matrix, v4);
        if (m.market) {
          const w = Number(process.env.BLEND_MARKET_WEIGHT || 0.85), p = probsOf(v4.matrix);
          const target = pool([{ probs: p, weight: 1 - w }, { probs: m.market, weight: w }]);
          const over = m.over > 0 ? poolBinary([{ p: p.over25, weight: 1 - w }, { p: m.over, weight: w }]) : null;
          record("blend-v1 (v4 + market)", m, reweightMatrix(v4.matrix, target, over), v4);
        }
      }
    }
    done.push(...today);
  }
}
const table = {};
for (const [name, g] of Object.entries(grades)) {
  const s = summarizeGrades(g), share = (k) => { const x = g.filter((y) => y[k] !== null); return +(x.filter((y) => y[k]).length / x.length).toFixed(4); };
  table[name] = { n: s.n, winner: s.winnerAccuracy, logLoss: s.logLoss, brier: s.brier, rps: s.rps, exact: s.exactScore, top3: s.top3Score, scoreLogLoss: s.scoreLogLoss,
    ...(name.startsWith("blend") ? {} : { shownNow: share("shownExact"), shownPickOnly: share("pickExact") }) };
}
if (!Object.keys(table).length) throw new Error("No matches every model could predict: give at least two seasons.");
console.table(table);
