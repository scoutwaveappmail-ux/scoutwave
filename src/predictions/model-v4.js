// ratings-v4: forecasts from multi-season, opponent-adjusted, time-decayed ratings (strength.js).
// Server-only (api/_models.js). Backtest and settings: docs/MODEL_V4.md. Measure changes with scripts/evaluate.mjs.
import { fitStrengths } from "./strength.js";
import { scoreMatrix, summarize } from "./model.js";
import { probsOf } from "./blend.js";
import { scoreForPick, safePickFromMatrix } from "./metrics.js";

export const MODEL_VERSION = "ratings-v4";
const DRAW_BOOST = 1.04, MIN_MATCHES = 100, MIN_SPAN_DAYS = 300, MIN_GAMES = 3, DAY = 86400000;
const clamp = (v) => Math.max(0.2, Math.min(4.5, v));
const r2 = (v) => Math.round(v * 100) / 100, r3 = (v) => Math.round(v * 1000) / 1000, pc = (p) => Math.round(p * 1000) / 10;

// A stored-prediction object from a score grid (also used by the blend, so every figure comes from one grid).
export function fromMatrix(grid, { model, xg, confidence, basis, drivers }) {
  const probs = summarize(grid), exact = probsOf(grid), all = [];
  grid.forEach((row, i) => row.forEach((p, j) => all.push({ home: i, away: j, p })));
  all.sort((a, b) => b.p - a.p);
  const [pick, pickProb] = [["home", probs.home], ["draw", probs.draw], ["away", probs.away]].sort((a, b) => b[1] - a[1])[0];
  const score = scoreForPick(pick, all), matrix = grid.map((row) => row.map((p) => Math.round(p * 1e6) / 1e6));
  const cell = (s) => ({ home: s.home, away: s.away, p: pc(s.p) });
  return {
    model, safe: safePickFromMatrix(matrix), probs: { home: probs.home, draw: probs.draw, away: probs.away }, pick, pickProb,
    confidence: confidence(pickProb), xg, likelyScore: { home: score.home, away: score.away }, likelyScoreProb: pc(score.p),
    topScores: all.slice(0, 3).map(cell), top5: all.slice(0, 5).map(cell), over25: probs.over25, under25: 100 - probs.over25, btts: probs.btts,
    exact, matrix, basis, drivers,
  };
}

// matches (this season) and history (this and earlier seasons): [{ date, home, away, hg, ag }].
// Returns null without enough earlier history: on one season alone these ratings are no better than poisson-v2.
export function predictFromHistory({ homeId, awayId, history, matches, now = Date.now() }) {
  const past = (history?.length ? history : matches || []).filter((m) => m.date < now);
  if (homeId === awayId || past.length < MIN_MATCHES) return null;
  if (now - past.reduce((min, m) => Math.min(min, m.date), now) < MIN_SPAN_DAYS * DAY) return null;
  const fit = fitStrengths(past, now);
  if (!fit) return null;
  const home = fit.team(homeId), away = fit.team(awayId);
  if (home.games < MIN_GAMES || away.games < MIN_GAMES) return null;
  const lh = clamp(fit.homeRate * home.attack * away.defence), la = clamp(fit.awayRate * away.attack * home.defence);
  const games = Math.min(home.games, away.games);
  // Goals per game over the last year, for the "why" figures on the match page.
  const recent = past.filter((m) => now - m.date <= 365 * DAY);
  const per = (filter, goals) => { const x = recent.filter(filter); return x.length ? r2(x.reduce((s, m) => s + goals(m), 0) / x.length) : 0; };
  const atHome = (m) => m.home === homeId, onRoad = (m) => m.away === awayId;
  const team = (t) => ({ attack: r3(t.attack), defence: r3(t.defence) });
  return fromMatrix(scoreMatrix(lh, la, DRAW_BOOST), {
    model: MODEL_VERSION, xg: { home: r2(lh), away: r2(la) },
    confidence: (p) => (games < 8 ? "low" : p >= 55 && games >= 20 ? "high" : p >= 42 ? "medium" : "low"),
    basis: { gamesHome: home.games, gamesAway: away.games, leagueAvgHome: r2(fit.homeRate), leagueAvgAway: r2(fit.awayRate), formUsed: false, matches: fit.n, ratings: { home: team(home), away: team(away) } },
    drivers: { homeScoring: per(atHome, (m) => m.hg), awayConceding: per(onRoad, (m) => m.hg), awayScoring: per(onRoad, (m) => m.ag), homeConceding: per(atHome, (m) => m.ag) },
  });
}
