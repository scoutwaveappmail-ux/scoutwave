// Scoring for predictions. Pure functions (no network, no DOM) shared by the
// server job and the tests. Lower is better for Brier and log loss.
import { halfJoint, halfParams, DEFAULT_HALF } from "./halves.js";
const EPS = 1e-4;
const clampP = (p) => Math.min(1 - EPS, Math.max(EPS, p));
const round = (v, d = 3) => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : null);

export const outcomeOf = (h, a) => (h > a ? "home" : h < a ? "away" : "draw");

// probs: fractions { home, draw, away }
export const brier1x2 = (probs, outcome) =>
  ["home", "draw", "away"].reduce((s, k) => s + ((probs[k] ?? 0) - (k === outcome ? 1 : 0)) ** 2, 0);
// Ranked probability score: like Brier, but calling a draw when the home side won is less wrong than calling an away win.
export const rps1x2 = (probs, outcome) =>
  ((probs.home - (outcome === "home" ? 1 : 0)) ** 2 + (probs.away - (outcome === "away" ? 1 : 0)) ** 2) / 2;
export const logLoss1x2 = (probs, outcome) => -Math.log(clampP(probs[outcome] ?? 0));
export const binaryBrier = (p, hit) => (p - (hit ? 1 : 0)) ** 2;
export const binaryLogLoss = (p, hit) => -Math.log(clampP(hit ? p : 1 - p));

// The predicted score must agree with the pick (home pick: home scores more). The single likeliest score overall is
// often 1-1 even when one side is the clear pick, so take the likeliest score among those that match the pick.
export function scoreForPick(pick, scores) {
  let best = null;
  for (const s of scores) if (outcomeOf(s.home, s.away) === pick && (!best || s.p > best.p)) best = s;
  return best;
}
export const gridScores = (matrix) => (Array.isArray(matrix) ? matrix.flatMap((row, i) => row.map((p, j) => ({ home: i, away: j, p }))) : []);

// From this kick-off on (31 Dec 2026, Lagos time) the predicted score must also match the goal figures shown with it.
// Earlier matches keep the score people already saw.
export const CONSISTENT_FROM = Date.parse("2026-12-30T23:00:00Z");

// Likeliest score that agrees with the pick and with as many goal calls (50% or more = yes) as one score can.
// When the calls cannot all be true together, Over 2.5 counts most, then BTTS, Over 1.5 and Over 3.5.
export function consistentScore(prediction, scores, detail) {
  const calls = [[prediction.over25, (s) => s.home + s.away > 2, 8], [prediction.btts, (s) => s.home > 0 && s.away > 0, 4],
    [detail?.over15, (s) => s.home + s.away > 1, 2], [detail?.over35, (s) => s.home + s.away > 3, 1]].filter(([p]) => Number.isFinite(p));
  let best = null;
  for (const s of scores) {
    if (outcomeOf(s.home, s.away) !== prediction.pick) continue;
    const fit = calls.reduce((t, [p, test, weight]) => t + (test(s) === (p >= 50) ? weight : 0), 0);
    if (!best || fit > best.fit || (fit === best.fit && s.p > best.p)) best = { ...s, fit };
  }
  return best;
}

// Repairs a stored prediction whose score contradicts its pick. Uses only what was recorded before kick-off.
// PREDICT_PICK_SCORE_SINCE (ISO time): from that kick-off on, show the likeliest score that agrees with the pick and stop
// bending it to the goal figures. In backtest this lifts the shown score's hit rate from 8.7% to 11.1% (docs/MODEL_V4.md).
const pickScoreSince = () => Date.parse(globalThis.process?.env?.PREDICT_PICK_SCORE_SINCE || "");

export function alignScore(prediction, matrix, kickoff, since = pickScoreSince()) {
  const { pick, likelyScore: s } = prediction || {};
  if (pick && s && Date.parse(kickoff) >= since) {
    const best = scoreForPick(pick, gridScores(matrix));
    if (best) return { ...prediction, likelyScore: { home: best.home, away: best.away }, likelyScoreProb: Math.round(best.p * 1000) / 10 };
  }
  if (pick && s && !(Date.parse(kickoff) >= since) && Date.parse(kickoff) >= CONSISTENT_FROM) {
    const grid = gridScores(matrix).map((x) => ({ ...x, p: Math.round(x.p * 1000) / 10 }));
    const found = consistentScore(prediction, grid.length ? grid : [...(prediction.top5 || []), ...(prediction.topScores || [])], detailFromMatrix(matrix, prediction.xg));
    if (found) return { ...prediction, likelyScore: { home: found.home, away: found.away }, likelyScoreProb: found.p };
  }
  if (!pick || !s || outcomeOf(s.home, s.away) === pick) return prediction;
  const grid = gridScores(matrix).map((x) => ({ ...x, p: Math.round(x.p * 1000) / 10 }));
  const found = scoreForPick(pick, grid.length ? grid : [...(prediction.top5 || []), ...(prediction.topScores || [])]);
  // No grid and no listed score fits: the smallest score that does.
  const score = found || (pick === "home" ? { home: 1, away: 0 } : pick === "away" ? { home: 0, away: 1 } : { home: 1, away: 1 });
  return { ...prediction, likelyScore: { home: score.home, away: score.away }, likelyScoreProb: found?.p ?? null };
}

// No pick may contradict the predicted score: a 0-2 prediction cannot also say "both teams score" or "over 2.5".
// True when `key` of `market` can happen with that final score (or when there is no score to check against).
export function fitsScore(market, key, score, line) {
  const h = score?.home, a = score?.away;
  if (!Number.isFinite(h) || !Number.isFinite(a)) return true;
  const sign = (x, y) => (x > y ? "1" : x < y ? "2" : "X");
  const half = (k) => (k === "1" ? h > 0 : k === "2" ? a > 0 : true); // a side that never scores cannot lead at half time
  if (market === "winner") return key === outcomeOf(h, a);
  if (market === "ou15" || market === "ou25" || market === "ou35") return (h + a > Number(market.slice(2)) / 10) === (key === "over");
  if (market === "btts") return (h > 0 && a > 0) === (key === "yes");
  if (market === "dc") return key.toUpperCase().includes(sign(h, a));
  if (market === "ht") return half(key);
  if (market === "htft") return half(key[0]) && key[2] === sign(h, a);
  if (market === "hcp") return sign(h + line, a) === key;
  if (market === "safe") return safeHit(key, h, a);
  return true;
}

// The "safer pick": of four markets that are often very likely (home or draw, away or draw, over 1.5 goals, under 3.5
// goals) the likeliest one, kept only when the model puts it at 80% or more. Not every match has one. matrix[i][j] =
// P(home scores i, away scores j). Worked out from the stored score grid, so past predictions can be graded on it.
export const SAFE_MIN = 0.8;
export function safePickFromMatrix(matrix, min = SAFE_MIN) {
  if (!Array.isArray(matrix) || !matrix.length) return null;
  let home = 0, draw = 0, away = 0, over15 = 0, under35 = 0, total = 0;
  matrix.forEach((row, i) => row.forEach((p, j) => { total += p; if (i > j) home += p; else if (i === j) draw += p; else away += p; if (i + j >= 2) over15 += p; if (i + j <= 3) under35 += p; }));
  if (!(total > 0.9)) return null; // an incomplete grid says nothing
  // Ties (and float noise) resolve in the order listed, so the same grid always gives the same pick.
  const [market, p] = [["1x", home + draw], ["x2", draw + away], ["over15", over15], ["under35", under35]].map(([m, v]) => [m, Math.round((v / total) * 1e4) / 1e4]).sort((a, b) => b[1] - a[1])[0];
  return p >= min ? { market, prob: Math.round(p * 100) } : null;
}
// Every market the Slip Generator can use, as fractions 0..1, worked out from the stored score grid (matrix[i][j] =
// P(home scores i, away scores j)). Exact: nothing here is estimated. null when the grid is missing or incomplete.
export function marketsFromMatrix(matrix) {
  if (!Array.isArray(matrix) || !matrix.length) return null;
  let home = 0, draw = 0, away = 0, o15 = 0, o25 = 0, o35 = 0, o45 = 0, btts = 0, total = 0;
  matrix.forEach((row, i) => row.forEach((p, j) => {
    total += p;
    if (i > j) home += p; else if (i === j) draw += p; else away += p;
    if (i + j >= 2) o15 += p; if (i + j >= 3) o25 += p; if (i + j >= 4) o35 += p; if (i + j >= 5) o45 += p;
    if (i > 0 && j > 0) btts += p;
  }));
  if (!(total > 0.9)) return null;
  const r = (v) => Math.round((v / total) * 1e4) / 1e4;
  return { home: r(home), draw: r(draw), away: r(away), dc1x: r(home + draw), dcx2: r(draw + away), dc12: r(home + away), over15: r(o15), over25: r(o25), over35: r(o35), over45: r(o45), btts: r(btts) };
}
export const safeHit = (market, h, a) => (market === "1x" ? h >= a : market === "x2" ? a >= h : market === "over15" ? h + a >= 2 : h + a <= 3);

// Half time, half time / full time and handicap, in percent, for the Games list markets.
// Handicap is exact from the score grid: one goal against the favourite. The half markets split each final score
// of the same grid into halves (halves.js); `half` is the { share, level } saved with the prediction.
export function extraMarkets(matrix, xg, half) {
  if (!Array.isArray(matrix) || !matrix.length) return null;
  const sign = (h, a) => (h > a ? "1" : h < a ? "2" : "X");
  const cells = gridScores(matrix);
  const total = cells.reduce((s, c) => s + c.p, 0);
  if (!(total > 0.9)) return null;
  const full = { 1: 0, X: 0, 2: 0 };
  for (const c of cells) full[sign(c.home, c.away)] += c.p / total;
  const line = full[1] >= full[2] ? -1 : 1; // added to the home score
  const handicap = { 1: 0, X: 0, 2: 0 };
  for (const c of cells) handicap[sign(c.home + line, c.away)] += c.p / total;
  const pct = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v * 100)]));
  const out = { handicap: { line, ...pct(handicap) } };

  const lh = Number(xg?.home), la = Number(xg?.away);
  if (!(lh > 0 && la > 0)) return out;
  const halves = halfJoint(matrix, half);
  return { ...out, ht: pct(halves.ht), htft: pct(halves.htft) };
}

// matrix[i][j] = P(home scores i, away scores j). 1-based rank of the real score (null if outside the grid).
export function scoreRank(matrix, h, a) {
  if (!Array.isArray(matrix) || !matrix[h] || matrix[h][a] === undefined) return null;
  const mine = matrix[h][a];
  let better = 0;
  for (let i = 0; i < matrix.length; i++) for (let j = 0; j < matrix[i].length; j++) if (matrix[i][j] > mine) better++;
  return better + 1;
}
export const scoreLogLoss = (matrix, h, a) => -Math.log(Math.max(1e-6, matrix?.[h]?.[a] ?? 0));

// Hit or miss for each thing a shown prediction said, once the 90-minute score is known.
export function marksFor(prediction, h, a) {
  if (!prediction || !Number.isFinite(h) || !Number.isFinite(a)) return [];
  const { pick, likelyScore: s, over25, btts, safe } = prediction;
  // The Goals and BTTS calls follow the predicted score, as on screen; without a score, the chances.
  const scored = Number.isFinite(s?.home);
  const over = scored ? s.home + s.away > 2 : over25 >= 50;
  const both = scored ? s.home > 0 && s.away > 0 : btts >= 50;
  return [
    pick && { key: "winner", label: "Result", hit: pick === outcomeOf(h, a) },
    Number.isFinite(s?.home) && { key: "score", label: "Score", hit: s.home === h && s.away === a },
    Number.isFinite(over25) && { key: "ou", label: over ? "Over 2.5" : "Under 2.5", hit: over === (h + a > 2) },
    Number.isFinite(btts) && { key: "btts", label: both ? "BTTS yes" : "BTTS no", hit: both === (h > 0 && a > 0) },
    safe?.market && fitsScore("safe", safe.market, s) && { key: "safe", label: "Safer pick", hit: safeHit(safe.market, h, a) },
  ].filter(Boolean);
}

// Grade one prediction against the 90-minute result.
export function gradeOne({ probs, matrix }, h, a) {
  const outcome = outcomeOf(h, a);
  const p = { home: probs.home, draw: probs.draw, away: probs.away };
  const pick = Object.entries(p).sort((x, y) => y[1] - x[1])[0][0];
  const over = h + a > 2, btts = h > 0 && a > 0;
  const rank = scoreRank(matrix, h, a);
  const safe = safePickFromMatrix(matrix);
  return {
    safe: safe ? { ...safe, hit: safeHit(safe.market, h, a) } : null,
    outcome, pick, pickCorrect: pick === outcome,
    brier: round(brier1x2(p, outcome), 4), rps: round(rps1x2(p, outcome), 4), logLoss: round(logLoss1x2(p, outcome), 4),
    overCorrect: (probs.over25 >= 0.5) === over, bttsCorrect: (probs.btts >= 0.5) === btts,
    ouLogLoss: round(binaryLogLoss(probs.over25, over), 4), bttsLogLoss: round(binaryLogLoss(probs.btts, btts), 4),
    scoreRank: rank, exact: rank === 1, top3: rank !== null && rank <= 3, top5: rank !== null && rank <= 5,
    scoreLogLoss: matrix ? round(scoreLogLoss(matrix, h, a), 4) : null,
  };
}

const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
const share = (xs) => (xs.length ? xs.filter(Boolean).length / xs.length : null);

// Aggregate a list of grades (from gradeOne) into the headline figures.
export function summarizeGrades(grades) {
  const g = grades.filter(Boolean);
  const n = g.length;
  return {
    n,
    winnerAccuracy: round(share(g.map((x) => x.pickCorrect))),
    overUnderAccuracy: round(share(g.map((x) => x.overCorrect))),
    bttsAccuracy: round(share(g.map((x) => x.bttsCorrect))),
    safeN: g.filter((x) => x.safe).length, safeAccuracy: round(share(g.filter((x) => x.safe).map((x) => x.safe.hit))),
    brier: round(avg(g.map((x) => x.brier)), 4),
    logLoss: round(avg(g.map((x) => x.logLoss)), 4),
    rps: round(avg(g.filter((x) => x.rps != null).map((x) => x.rps)), 4),
    shownExact: round(share(g.filter((x) => x.shownExact != null).map((x) => x.shownExact))),
    exactScore: round(share(g.map((x) => x.exact))),
    top3Score: round(share(g.map((x) => x.top3))),
    top5Score: round(share(g.map((x) => x.top5))),
    scoreLogLoss: round(avg(g.filter((x) => x.scoreLogLoss != null).map((x) => x.scoreLogLoss)), 3),
  };
}

// Calibration: of all the times we said ~X%, how often did it happen? points: [{ p: 0..1, hit: bool }]
export function calibration(points, bins = 10) {
  const rows = Array.from({ length: bins }, (_, i) => ({ from: i / bins, to: (i + 1) / bins, n: 0, p: 0, hits: 0 }));
  for (const { p, hit } of points) {
    const i = Math.min(bins - 1, Math.max(0, Math.floor(p * bins)));
    rows[i].n++; rows[i].p += p; rows[i].hits += hit ? 1 : 0;
  }
  return rows.filter((r) => r.n).map((r) => ({ from: round(r.from, 2), to: round(r.to, 2), n: r.n, predicted: round(r.p / r.n), actual: round(r.hits / r.n) }));
}

// Compare another source (market or Forebet) with ours on the SAME matches.
// bench: { probs?: { home, draw, away }, topScores?: ["2-1", ...] }
export function gradeBenchmark(bench, h, a) {
  const outcome = outcomeOf(h, a);
  const out = {};
  const p = bench?.probs;
  if (p && Number.isFinite(p.home) && Number.isFinite(p.draw) && Number.isFinite(p.away)) {
    const sum = p.home + p.draw + p.away || 1;
    const q = { home: p.home / sum, draw: p.draw / sum, away: p.away / sum };
    out.brier = round(brier1x2(q, outcome), 4);
    out.logLoss = round(logLoss1x2(q, outcome), 4);
    out.pickCorrect = Object.entries(q).sort((x, y) => y[1] - x[1])[0][0] === outcome;
  }
  const list = Array.isArray(bench?.topScores) ? bench.topScores : [];
  if (list.length) {
    const at = list.indexOf(`${h}-${a}`);
    out.exact = at === 0;
    out.top3 = at >= 0 && at < 3;
    out.top5 = at >= 0 && at < 5;
    out.scoreListLength = list.length;
  }
  return out;
}

// Extra figures for the match card. Goal counts, clean sheets and first scorer come from the score grid.
// First scorer assumes both sides' scoring rates keep the same ratio all match. The half split is an
// assumption (about 45% of goals before half time), not something fitted to Scoutwave's data.
const FIRST_HALF_SHARE = DEFAULT_HALF.share;
// Assumed share of goals per 15 minutes (first three add up to FIRST_HALF_SHARE). Not fitted.
const INTERVALS = [["0-15", 0.13], ["16-30", 0.15], ["31-45", 0.17], ["46-60", 0.17], ["61-75", 0.18], ["76-90", 0.20]];
// Percent chance of 0, 1 and 2+ goals for a Poisson mean.
function goalSpread(mean) {
  const none = Math.round(Math.exp(-mean) * 100), one = Math.round(mean * Math.exp(-mean) * 100);
  return [none, one, 100 - none - one];
}
export function detailFromMatrix(matrix, xg, halfSettings) {
  const firstShare = halfParams(halfSettings).share;
  if (!Array.isArray(matrix) || !matrix.length) return null;
  const goals = [0, 0, 0, 0, 0]; // 0, 1, 2, 3, 4+
  let total = 0, csHome = 0, csAway = 0;
  matrix.forEach((row, i) => row.forEach((p, j) => {
    total += p;
    goals[Math.min(4, i + j)] += p;
    if (j === 0) csHome += p;
    if (i === 0) csAway += p;
  }));
  if (!(total > 0.9)) return null;
  const pct = (v) => Math.round(v * 100);
  const exactGoals = goals.map((v) => pct(v / total));
  const none = goals[0] / total;
  const lh = Number(xg?.home), la = Number(xg?.away);
  const rates = lh > 0 && la > 0;
  const half = (share) => pct(1 - Math.exp(-(lh + la) * share)); // chance of at least one goal
  return {
    exactGoals,
    over05: pct(1 - none), over15: pct((goals[2] + goals[3] + goals[4]) / total), over35: pct(goals[4] / total),
    cleanSheet: { home: pct(csHome / total), away: pct(csAway / total) },
    firstGoal: rates ? { home: pct((1 - none) * lh / (lh + la)), away: pct((1 - none) * la / (lh + la)), none: pct(none) } : null,
    goalTiming: rates ? INTERVALS.map(([minutes, share]) => ({ minutes, goal: pct(1 - Math.exp(-(lh + la) * share)) })) : null,
    halfGoals: rates ? { first: goalSpread((lh + la) * firstShare), second: goalSpread((lh + la) * (1 - firstShare)) } : null,
    halfGoal: rates ? { first: half(firstShare), second: half(1 - firstShare) } : null,
  };
}

// Live chances for the 90-minute result: goals still to come (pre-match expected goals, scaled by the time
// left) added to the current score. Red cards, injuries and tactics are ignored. Not yet back-tested.
export function liveFromScore(xg, score, status, minute) {
  const lh = Number(xg?.home), la = Number(xg?.away), h = Number(score?.home), a = Number(score?.away);
  const m = status === "HT" ? 45 : Number(minute);
  if (!["1H", "HT", "2H"].includes(status) || !(lh > 0 && la > 0) || score?.home == null || score?.away == null || !(m >= 0)) return null;
  const share = status === "2H"
    ? (1 - FIRST_HALF_SHARE) * Math.max(3, 90 - m) / 45
    : (1 - FIRST_HALF_SHARE) + FIRST_HALF_SHARE * Math.max(0, 45 - m) / 45;
  const pmf = (l) => { const out = [Math.exp(-l)]; for (let k = 1; k <= 10; k++) out.push(out[k - 1] * l / k); return out; };
  const ph = pmf(lh * share), pa = pmf(la * share);
  let home = 0, draw = 0, away = 0, total = 0, best = { p: -1 };
  ph.forEach((x, i) => pa.forEach((y, j) => {
    const p = x * y, fh = h + i, fa = a + j;
    total += p;
    if (fh > fa) home += p; else if (fh === fa) draw += p; else away += p;
    if (p > best.p) best = { p, home: fh, away: fa };
  }));
  const pct = (v) => Math.round(v / total * 100);
  return { home: pct(home), draw: pct(draw), away: pct(away), score: { home: best.home, away: best.away }, scoreProb: pct(best.p), moreGoal: pct(total - ph[0] * pa[0]) };
}

// The call shown beside the predicted score: a real market chance from the model, never a raised one. It must agree with
// the predicted score. The strongest call is used. Null when none reaches 56%.
export function confidencePick(prediction) {
  const m = prediction?.markets || marketsFromMatrix(prediction?.matrix);
  const p = prediction?.probs || {};
  const over25 = m ? m.over25 * 100 : prediction?.over25, btts = m ? m.btts * 100 : prediction?.btts;
  const all = [
    ["winner", "home", p.home], ["winner", "away", p.away],
    ["dc", "1X", m ? m.dc1x * 100 : p.home + p.draw], ["dc", "X2", m ? m.dcx2 * 100 : p.draw + p.away], ["dc", "12", m ? m.dc12 * 100 : p.home + p.away],
    ["ou15", "over", m?.over15 * 100], ["ou35", "under", (1 - m?.over35) * 100],
    ["ou25", "over", over25], ["ou25", "under", 100 - over25],
    ["btts", "yes", btts], ["btts", "no", 100 - btts],
  ].map(([market, key, v]) => ({ market, key, prob: Math.round(v) }))
    .filter((c) => c.prob >= 56 && c.prob <= 100 && fitsScore(c.market, c.key, prediction?.likelyScore));
  return all.sort((a, b) => b.prob - a.prob)[0] || null;
}
