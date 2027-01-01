// Walk-forward backtest on one league. Usage: node tools/backtest.mjs results.csv [...more seasons, oldest first]
// CSV columns (football-data.co.uk layout): Date (dd/mm/yyyy), HomeTeam, AwayTeam, FTHG, FTAG.
// With HTHG and HTAG columns, half time and HT/FT are scored too: fixed 45% split against settings learned from
// earlier matches only.
// Each day is predicted using only earlier days of the same file (season). Only matches every model can price are scored.
import { readFileSync } from "node:fs";
import { ALL_MODELS } from "../api/_models.js";
import { tableFromResults } from "../api/_backupPredict.js";
import { gradeOne } from "../src/predictions/metrics.js";
import { gradeHalf, fitHalfParams, summarizeHalves, DEFAULT_HALF } from "../src/predictions/halves.js";
import { MODEL_VERSION } from "../src/predictions/model.js";

const rps = (p, h, a) => { const c1 = p.home - (h > a), c2 = p.home + p.draw - (h >= a); return (c1 * c1 + c2 * c2) / 2; };
const stats = {};
let n = 0;
const halves = { fixed45: [], fitted: [] };
for (const file of process.argv.slice(2)) {
  const [head, ...lines] = readFileSync(file, "utf8").replace(/^\uFEFF/, "").trim().split(/\r?\n/).map((l) => l.split(","));
  const col = Object.fromEntries(head.map((k, i) => [k, i]));
  const all = lines.filter((l) => l[col.FTHG] && l[col.FTAG]).map((l) => {
    const [d, m, y] = l[col.Date].split("/").map(Number);
    return { at: Date.UTC(y < 100 ? y + 2000 : y, m - 1, d), home: { id: l[col.HomeTeam] }, away: { id: l[col.AwayTeam] }, h: +l[col.FTHG], a: +l[col.FTAG],
      hh: l[col.HTHG] ? +l[col.HTHG] : null, ha: l[col.HTAG] ? +l[col.HTAG] : null };
  }).sort((a, b) => a.at - b.at);
  for (const m of all) {
    const past = all.filter((x) => x.at < m.at);
    if (!past.length) continue;
    const rows = tableFromResults(past);
    const formOf = (id) => (rows.find((r) => r.team.id === id)?.form || "").split("");
    const input = { homeId: m.home.id, awayId: m.away.id, rows, now: m.at, form: { home: formOf(m.home.id), away: formOf(m.away.id) },
      matches: past.map((x) => ({ date: x.at, home: x.home.id, away: x.away.id, hg: x.h, ag: x.a })) };
    const preds = ALL_MODELS.map((x) => [x.model, x.predict(input)]);
    // Baseline: the plain home / draw / away shares so far.
    const share = (f) => (past.filter(f).length + 1) / (past.length + 3);
    const base = { home: share((x) => x.h > x.a), draw: share((x) => x.h === x.a), away: share((x) => x.h < x.a) };
    if (preds.some(([, p]) => !p)) continue;
    n++;
    const matrix = preds.find(([name]) => name === MODEL_VERSION)[1].matrix;
    const history = past.filter((x) => x.hh !== null).map((x) => ({ htHome: x.hh, htAway: x.ha, home: x.h, away: x.a, at: x.at }));
    for (const [name, params] of [["fixed45", DEFAULT_HALF], ["fitted", fitHalfParams(history, { now: m.at })]]) {
      if (m.hh !== null) halves[name].push(gradeHalf(matrix, params, m.hh, m.ha, m.h, m.a));
    }
    for (const [name, p] of [...preds, ["baseline", { exact: base }]]) {
      const s = (stats[name] ||= {});
      const e = p.exact;
      const v = { rps: rps(e, m.h, m.a), logLoss: -Math.log(Math.max(1e-12, m.h > m.a ? e.home : m.h < m.a ? e.away : e.draw)) };
      if (p.matrix) {
        const g = gradeOne({ probs: e, matrix: p.matrix }, m.h, m.a);
        Object.assign(v, { brier: g.brier, winner: +g.pickCorrect, exact: +g.exact, top3: +g.top3, top5: +g.top5, over25: +g.overCorrect, btts: +g.bttsCorrect, shows11: +(p.likelyScore.home === 1 && p.likelyScore.away === 1) });
      }
      for (const k in v) s[k] = (s[k] || 0) + v[k];
    }
  }
}
console.log("matches scored:", n);
for (const [name, s] of Object.entries(stats)) console.log(name, Object.fromEntries(Object.entries(s).map(([k, v]) => [k, +(v / n).toFixed(4)])));
for (const [name, g] of Object.entries(halves)) if (g.length) console.log("half time,", name, summarizeHalves(g));
