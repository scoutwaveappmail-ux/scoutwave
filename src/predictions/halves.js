// Half time and HT/FT, worked out from the full-time score grid. Pure functions: no network, no DOM.
//
// Every final score (h, a) in the grid is split into halves: each goal falls in the first half with
// probability `share`, so the first-half goals (i, j) follow two binomials. `level` then raises (>1) or
// lowers (<1) the splits that leave the match level at half time. Splits are normalised inside each final
// score, so the full-time chances stay exactly those of the grid (draw calibration included).
// With level = 1 this is the same idea as two independent Poisson halves, without the rescaling step.
export const DEFAULT_HALF = Object.freeze({ share: 0.45, level: 1 });

const SHARE_RANGE = [0.4, 0.5], LEVEL_RANGE = [0.8, 1.25];
const PRIOR_GOALS = 2000;  // a league's own share counts half once it has this many goals (about two seasons). Not fitted.
const LEVEL_SD = 0.08;     // how far `level` is expected to sit from 1 (on the log scale). Not fitted.
const HALF_LIFE_DAYS = 730, DAY = 86400000;

const clamp = (v, [lo, hi]) => Math.max(lo, Math.min(hi, v));
const sign = (h, a) => (h > a ? "1" : h < a ? "2" : "X");
const goals = (v) => Number.isInteger(v) && v >= 0 && v <= 30;

export const halfParams = (p) => ({
  share: Number.isFinite(p?.share) ? clamp(p.share, SHARE_RANGE) : DEFAULT_HALF.share,
  level: Number.isFinite(p?.level) ? clamp(p.level, LEVEL_RANGE) : DEFAULT_HALF.level,
});

// row[n][k] = chance that k of n goals come in the first half
function binomialRows(max, s) {
  const rows = [[1]];
  for (let n = 1; n <= max; n++) rows.push(Array.from({ length: n + 1 }, (_, k) => (rows[n - 1][k] || 0) * (1 - s) + (rows[n - 1][k - 1] || 0) * s));
  return rows;
}

// P(half-time score | final score h-a) as [i, j, p] triples.
function splits(h, a, rows, level) {
  const out = [];
  let total = 0;
  for (let i = 0; i <= h; i++) for (let j = 0; j <= a; j++) {
    const p = rows[h][i] * rows[a][j] * (i === j ? level : 1);
    out.push([i, j, p]);
    total += p;
  }
  for (const s of out) s[2] /= total;
  return out;
}

// matrix[h][a] = P(final score h-a). -> { ht: {1,X,2}, htft: {"1/1", ...} } as fractions, or null.
export function halfJoint(matrix, params) {
  if (!Array.isArray(matrix) || !matrix.length) return null;
  const { share, level } = halfParams(params);
  const max = Math.max(matrix.length, ...matrix.map((r) => r.length)) - 1;
  const rows = binomialRows(max, share);
  const ht = { 1: 0, X: 0, 2: 0 }, htft = {};
  for (const x of ["1", "X", "2"]) for (const y of ["1", "X", "2"]) htft[`${x}/${y}`] = 0;
  let total = 0;
  matrix.forEach((row, h) => row.forEach((p, a) => {
    total += p;
    const ft = sign(h, a);
    for (const [i, j, q] of splits(h, a, rows, level)) {
      const half = sign(i, j);
      ht[half] += p * q;
      htft[`${half}/${ft}`] += p * q;
    }
  }));
  if (!(total > 0.9)) return null;
  for (const o of [ht, htft]) for (const k in o) o[k] /= total;
  return { ht, htft };
}

// Learns `share` and `level` from finished matches. Needs only the two scores, no prediction.
// matches: [{ htHome, htAway, home, away, at? (ms) }]. prior: the values to start from.
export function fitHalfParams(matches, { prior = DEFAULT_HALF, priorGoals = PRIOR_GOALS, now = Date.now(), fitLevel = true } = {}) {
  const base = halfParams(prior);
  const used = (matches || []).filter((m) => goals(m?.htHome) && goals(m.htAway) && goals(m.home) && goals(m.away) && m.htHome <= m.home && m.htAway <= m.away)
    .map((m) => ({ ...m, w: Number.isFinite(m.at) ? 0.5 ** (Math.max(0, now - m.at) / (HALF_LIFE_DAYS * DAY)) : 1 }));
  let first = 0, all = 0;
  for (const m of used) { first += m.w * (m.htHome + m.htAway); all += m.w * (m.home + m.away); }
  const share = clamp((first + priorGoals * base.share) / (all + priorGoals), SHARE_RANGE);
  if (!fitLevel || !used.length) return { share, level: base.level, n: used.length };

  const max = used.reduce((t, m) => Math.max(t, m.home, m.away), 0);
  const rows = binomialRows(max, share);
  const score = (level) => used.reduce((s, m) => {
    const hit = splits(m.home, m.away, rows, level).find(([i, j]) => i === m.htHome && j === m.htAway);
    return s + m.w * Math.log(hit[2]);
  }, -(Math.log(level / base.level) ** 2) / (2 * LEVEL_SD ** 2));
  let [lo, hi] = LEVEL_RANGE;
  for (let i = 0; i < 25; i++) { // the log-likelihood has one peak: narrow in on it
    const a = lo + (hi - lo) / 3, b = hi - (hi - lo) / 3;
    if (score(a) < score(b)) lo = a; else hi = b;
  }
  return { share, level: (lo + hi) / 2, n: used.length };
}

const LOG_FLOOR = 1e-4;
const best = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);

// Scores one match's half-time and HT/FT chances. null when the half-time score is missing or impossible.
export function gradeHalf(matrix, params, htHome, htAway, home, away) {
  if (![htHome, htAway, home, away].every(goals) || htHome > home || htAway > away) return null;
  const j = halfJoint(matrix, params);
  if (!j) return null;
  const half = sign(htHome, htAway), key = `${half}/${sign(home, away)}`;
  const { ht, htft } = j;
  const r = (v) => Math.round(v * 10000) / 10000;
  const c1 = ht["1"] - (half === "1"), c2 = ht["1"] + ht.X - (half !== "2");
  return {
    score: [htHome, htAway], params: halfParams(params),
    brier: r(["1", "X", "2"].reduce((s, k) => s + (ht[k] - (k === half)) ** 2, 0)),
    rps: r((c1 * c1 + c2 * c2) / 2),
    logLoss: r(-Math.log(Math.max(LOG_FLOOR, ht[half]))),
    pickCorrect: best(ht, 1)[0] === half,
    htftLogLoss: r(-Math.log(Math.max(LOG_FLOOR, htft[key]))),
    htftCorrect: best(htft, 1)[0] === key,
    htftTop3: best(htft, 3).includes(key),
  };
}

export function summarizeHalves(grades) {
  const g = grades.filter(Boolean);
  const avg = (k) => (g.length ? Math.round((g.reduce((s, x) => s + Number(x[k]), 0) / g.length) * 10000) / 10000 : null);
  return { n: g.length, ...Object.fromEntries(["brier", "rps", "logLoss", "pickCorrect", "htftLogLoss", "htftCorrect", "htftTop3"].map((k) => [k, avg(k)])) };
}
