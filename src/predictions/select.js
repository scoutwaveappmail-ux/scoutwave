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

// High-confidence 1X2 and correct-score picks. Thresholds and their backtest hit rates (36,900 matches, 2020-2026,
// blended probabilities): 1X2 >= 0.70: 80% hit on 6% of matches; >= 0.60: 73% on 16%. Likeliest score >= 0.14: 15.6%
// against 13.6% across all matches. No exact score is ever "safe": show that tier as a best guess, not a banker.
export const MARKET_RULES = { winnerStrong: 0.70, winnerMin: 0.60, scoreMin: 0.14, maxPerDay: 6 };

// rows: predictions rows for one day { fixture_id, probs (fractions), matrix }.
export function selectMarketTips(rows, rules = MARKET_RULES) {
  const winner = [], score = [];
  for (const r of rows) {
    const [pick, prob] = Object.entries({ home: r.probs?.home, draw: r.probs?.draw, away: r.probs?.away }).sort((a, b) => (b[1] || 0) - (a[1] || 0))[0];
    if (prob >= rules.winnerMin) winner.push({ fixtureId: r.fixture_id, tier: prob >= rules.winnerStrong ? "strong" : "solid", market: pick, prob });
    let best = { prob: 0 };
    (r.matrix || []).forEach((row, h) => row.forEach((p, a) => { if (p > best.prob) best = { h, a, prob: p }; }));
    if (best.prob >= rules.scoreMin) score.push({ fixtureId: r.fixture_id, market: `${best.h}-${best.a}`, prob: best.prob });
  }
  const top = (list) => list.sort((a, b) => b.prob - a.prob).slice(0, rules.maxPerDay);
  return { winner: top(winner), score: top(score) };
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
