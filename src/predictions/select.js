// Which recorded predictions are strong enough to publish. Pure: no requests, no storage.
export const RULES = {
  scoreMin: 0.30,   // likeliest exact score (correct-score tier)
  bankerMin: 0.85,  // double chance / goals line
  safeMin: 0.80,
  lowScores: ["0-0", "1-0", "0-1", "1-1", "2-0", "0-2"],
  maxPerDay: 6,
};

const side = (h, a) => (h > a ? "home" : h < a ? "away" : "draw");

// p is a stored prediction.prediction, matrix the stored score grid. Returns { tier, market, prob } or null.
export function classify(p, matrix, rules = RULES) {
  if (!p || !matrix?.length || p.confidence === "low") return null;
  let best = { prob: 0 };
  matrix.forEach((row, h) => row.forEach((prob, a) => { if (prob > best.prob) best = { h, a, prob }; }));
  if (best.prob >= rules.scoreMin && rules.lowScores.includes(`${best.h}-${best.a}`) && side(best.h, best.a) === p.pick)
    return { tier: "score", market: `${best.h}-${best.a}`, prob: best.prob };
  const safe = p.safe, prob = (safe?.prob || 0) / 100;
  if (prob >= rules.safeMin) return { tier: prob >= rules.bankerMin ? "banker" : "safe", market: safe.market, prob };
  return null;
}

// rows: predictions table rows for ONE day. Strongest first, correct scores and bankers ahead of safe picks.
export function selectTips(rows, rules = RULES) {
  const rank = { score: 2, banker: 1, safe: 0 };
  return rows.map((r) => { const tip = classify(r.prediction, r.matrix, rules); return tip && { fixtureId: r.fixture_id, ...tip }; })
    .filter(Boolean)
    .sort((a, b) => rank[b.tier] - rank[a.tier] || b.prob - a.prob)
    .slice(0, rules.maxPerDay);
}

// graded: [{ matrix, home, away }] with the 90-minute result. Exact, top-2 and top-3 score hit rates.
export function scoreHitRates(graded) {
  const hits = { exact: 0, top2: 0, top3: 0 };
  let n = 0;
  for (const { matrix, home, away } of graded) {
    if (!matrix?.length || !Number.isInteger(home) || !Number.isInteger(away)) continue;
    n++;
    const actual = matrix[home]?.[away];
    if (actual === undefined) continue;
    const rank = 1 + matrix.flat().filter((v) => v > actual).length;
    if (rank <= 1) hits.exact++;
    if (rank <= 2) hits.top2++;
    if (rank <= 3) hits.top3++;
  }
  return { n, ...Object.fromEntries(Object.entries(hits).map(([k, v]) => [k, n ? v / n : null])) };
}
