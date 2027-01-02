// Combining 1X2 / over 2.5 probabilities from several sources, and making the score grid agree with the result.
// Pure functions, no network. Probabilities are fractions.
const KEYS = ["home", "draw", "away"];
const FLOOR = 0.01;

export function normalise(p) {
  const v = KEYS.map((k) => Number(p?.[k]));
  if (!v.every((x) => Number.isFinite(x) && x >= 0)) return null;
  const t = v[0] + v[1] + v[2];
  return t > 0 ? { home: v[0] / t, draw: v[1] / t, away: v[2] / t } : null;
}

// Weighted log pool (geometric mean). entries: [{ probs, weight }]. Keeps sharp, agreeing sources sharp,
// where a plain average would drag every favourite toward the middle.
export function pool(entries) {
  const ok = entries.map((e) => ({ p: normalise(e.probs), w: Number(e.weight) })).filter((e) => e.p && e.w > 0);
  if (!ok.length) return null;
  const total = ok.reduce((s, e) => s + e.w, 0);
  return normalise(Object.fromEntries(KEYS.map((k) => [k, Math.exp(ok.reduce((s, e) => s + e.w * Math.log(Math.max(FLOOR, e.p[k])), 0) / total)])));
}

export function poolBinary(entries) {
  const p = pool(entries.filter((e) => Number.isFinite(e.p) && e.p > 0 && e.p < 1).map((e) => ({ probs: { home: e.p, draw: 0, away: 1 - e.p }, weight: e.weight })));
  return p ? p.home / (p.home + p.away) : null;
}

// Rescales a score grid so its home / draw / away (and, if given, over 2.5) totals equal the targets, changing the
// relative chances of scores inside each group as little as possible (iterative proportional fitting).
export function reweightMatrix(matrix, target, over25 = null, rounds = 20) {
  const t = normalise(target);
  let g = matrix.map((r) => r.slice());
  if (!t) return g;
  const outcome = (i, j) => (i > j ? "home" : i < j ? "away" : "draw");
  const scale = (groupOf, want) => {
    const have = {};
    g.forEach((r, i) => r.forEach((p, j) => { const k = groupOf(i, j); have[k] = (have[k] || 0) + p; }));
    g = g.map((r, i) => r.map((p, j) => { const k = groupOf(i, j); return have[k] > 0 ? (p * want[k]) / have[k] : 0; }));
  };
  const goals = over25 > 0 && over25 < 1 ? { over: over25, under: 1 - over25 } : null;
  for (let n = 0; n < (goals ? rounds : 1); n++) {
    if (goals) scale((i, j) => (i + j > 2 ? "over" : "under"), goals);
    scale(outcome, t); // last, so the 1X2 totals are exact
  }
  return g;
}

export function probsOf(matrix) {
  const out = { home: 0, draw: 0, away: 0, over25: 0, btts: 0 };
  matrix.forEach((r, i) => r.forEach((p, j) => {
    out[i > j ? "home" : i < j ? "away" : "draw"] += p;
    if (i + j > 2) out.over25 += p;
    if (i && j) out.btts += p;
  }));
  return out;
}
