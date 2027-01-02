// Slip Generator: builds a betting slip from Scoutwave's own predicted matches (the stored predictions, read from our
// own server: no football data service involved). Pure functions (tested without a
// browser); the screen is src/components/SlipGenerator.js.
//
// Odds here are MODEL odds: the fair price from the model's probability with a 6% margin taken off, the way a
// bookmaker prices it. They are not bookmaker prices, and the screen says so. Win chance is the product of the picks'
// probabilities (the matches are different games, so the picks are independent).
export const MARGIN = 0.94;
export const BET_TYPES = [
  { id: "winner", label: "Winner" },
  { id: "dc", label: "Double chance" },
  { id: "ou15", label: "Over / Under 1.5" },
  { id: "ou25", label: "Over / Under 2.5" },
  { id: "ou35", label: "Over / Under 3.5" },
  { id: "ou45", label: "Over / Under 4.5" },
  { id: "btts", label: "Both teams to score" },
];
// minP: the least likely a pick may be. rank: how the picks are ordered before the best N are taken.
export const RISKS = {
  safe: { label: "Safe", minP: 0.62, rank: (c) => c.p },
  balanced: { label: "Balanced", minP: 0.48, rank: (c) => c.p * c.odds },
  risky: { label: "Risky", minP: 0.33, rank: (c) => c.odds * Math.sqrt(c.p) },
};
export const MIN_GAMES = 2, MAX_GAMES = 10;
export const ODDS_RANGE = { min: 1.1, max: 3.5, step: 0.05, default: 1.1 }; // 1.2 would hide every pick above 78%

const r2 = (v) => Math.round(v * 100) / 100;
const oddsFor = (p) => Math.max(1.01, r2(MARGIN / p));

// P(total goals > line) for a Poisson total with mean lambda; line = 1, 2 or 3 (i.e. Over 1.5, 2.5, 3.5).
function poissonOver(lambda, k) {
  let term = Math.exp(-lambda), cdf = term;
  for (let i = 1; i <= k; i++) { term *= lambda / i; cdf += term; }
  return 1 - cdf;
}
// Goal lines come exactly from the stored score grid (`markets`). A prediction recorded without one (older rows) falls
// back to a goals curve fitted to the model's own Over 2.5 figure, so the three lines still agree with each other.
export function totalsFrom(prediction) {
  const m = prediction?.markets;
  if (m && [m.over15, m.over25, m.over35].every(Number.isFinite)) return { over15: m.over15, over25: m.over25, over35: m.over35, ...(Number.isFinite(m.over45) && { over45: m.over45 }) }; // exact, from the stored score grid
  const target = Number.isFinite(prediction?.over25) ? Math.min(0.97, Math.max(0.03, prediction.over25 / 100)) : null;
  const xg = (prediction?.xg?.home ?? 1.3) + (prediction?.xg?.away ?? 1.1);
  let lambda = Math.max(0.4, xg);
  if (target !== null) {
    let lo = 0.2, hi = 9;
    for (let i = 0; i < 40; i++) { lambda = (lo + hi) / 2; if (poissonOver(lambda, 2) < target) lo = lambda; else hi = lambda; }
  }
  return { over15: poissonOver(lambda, 1), over25: target ?? poissonOver(lambda, 2), over35: poissonOver(lambda, 3), over45: poissonOver(lambda, 4) };
}

// Every pick the model can offer for one match, with its probability (0 to 1) and model odds. One list per bet type.
export function candidatesFor(prediction, fx, types) {
  if (!prediction || prediction.locked || !prediction.probs) return [];
  const home = fx.teams?.home?.name || "Home", away = fx.teams?.away?.name || "Away";
  const m = prediction.markets || {}; // exact figures from the stored score grid when the server sent them
  const p = { home: m.home ?? prediction.probs.home / 100, draw: m.draw ?? prediction.probs.draw / 100, away: m.away ?? prediction.probs.away / 100 };
  const out = [];
  const xg = Number.isFinite(prediction.xg?.home) && Number.isFinite(prediction.xg?.away) ? prediction.xg.home.toFixed(1) + " - " + prediction.xg.away.toFixed(1) : "";
  const add = (type, pick, label, prob) => { if (prob > 0.01 && prob < 0.99 && fitsScore(type, pick, prediction.likelyScore)) out.push({ fixtureId: fx.fixture?.id, fx, type, pick, label, p: prob, odds: oddsFor(prob), xg }); };
  const on = (id) => types.includes(id);
  if (on("winner")) { add("winner", "home", home + " to win", p.home); add("winner", "draw", "Draw", p.draw); add("winner", "away", away + " to win", p.away); }
  if (on("dc")) { add("dc", "1x", home + " or draw", m.dc1x ?? p.home + p.draw); add("dc", "x2", away + " or draw", m.dcx2 ?? p.away + p.draw); add("dc", "12", "Either team to win (no draw)", m.dc12 ?? p.home + p.away); }
  const t = totalsFrom(prediction);
  for (const [id, line, over] of [["ou15", "1.5", t.over15], ["ou25", "2.5", t.over25], ["ou35", "3.5", t.over35], ["ou45", "4.5", t.over45 ?? poissonOver((prediction.xg?.home ?? 1.3) + (prediction.xg?.away ?? 1.1), 4)]]) {
    if (!on(id)) continue;
    add(id, "over", "Over " + line + " goals", over);
    add(id, "under", "Under " + line + " goals", 1 - over);
  }
  const btts = Number.isFinite(m.btts) ? m.btts : Number.isFinite(prediction.btts) ? prediction.btts / 100 : null;
  if (on("btts") && btts !== null) { add("btts", "yes", "Both teams to score", btts); add("btts", "no", "Not both teams to score", 1 - btts); }
  return out;
}

const START_BUFFER_MS = 5 * 60000; // a match that starts within 5 minutes is no longer offered
const startsLater = (c, now) => Date.parse(c.fx.fixture?.date) > now + START_BUFFER_MS;
const byKickoff = (a, b) => Date.parse(a.fx.fixture?.date) - Date.parse(b.fx.fixture?.date);

// Best pick per match for these settings, best first. skip: match ids to leave out.
function rankedBest(pool, { risk = "safe", types = BET_TYPES.map((t) => t.id), minOdds = ODDS_RANGE.default, minChance = null, leagues = [], jitter = 0, rng = Math.random, skip = new Set(), now = Date.now() } = {}) {
  const rule = RISKS[risk] || RISKS.safe;
  const floor = Number.isFinite(minChance) ? minChance : rule.minP;
  const best = [];
  for (const { fx, prediction } of pool) {
    if (skip.has(fx.fixture?.id) || (leagues.length && !leagues.includes(fx.league?.id)) || Date.parse(fx.fixture?.date) <= now + START_BUFFER_MS) continue;
    const fits = candidatesFor(prediction, fx, types).filter((c) => c.p >= floor && c.odds >= minOdds);
    if (!fits.length) continue;
    // One pick per match: the one this risk level likes best.
    const scored = fits.map((c) => ({ c, s: rule.rank(c) * (1 + (jitter ? (rng() - 0.5) * 2 * jitter : 0)) })).sort((a, b) => b.s - a.s);
    best.push(scored[0]);
  }
  return best.sort((a, b) => b.s - a.s);
}

export function summarise(picks) {
  return { picks, totalOdds: picks.length ? r2(picks.reduce((t, c) => t * c.odds, 1)) : 0, winChance: picks.length ? picks.reduce((t, c) => t * c.p, 1) : 0 };
}

// pool: [{ fx, prediction }]. options: { games, risk, types, minOdds, leagues (ids; empty = all), jitter (0..0.4), rng,
// locked (picks to keep: they stay whatever the filters say, unless the match has started), skip (match ids to avoid), now }.
// Returns { picks, totalOdds, winChance, short } where short is how many of the wanted games could not be filled.
export function buildSlip(pool, options = {}) {
  const wanted = Math.max(MIN_GAMES, Math.round(options.games ?? 2));
  const now = options.now ?? Date.now();
  const kept = (options.locked || []).filter((c) => startsLater(c, now)).slice(0, wanted);
  const taken = new Set([...(options.skip || []), ...kept.map((c) => c.fixtureId)]);
  const ranked = rankedBest(pool, { ...options, skip: taken, now });
  const fresh = (options.spread ? spreadPick(ranked, wanted - kept.length, kept) : ranked.slice(0, wanted - kept.length).map((x) => x.c));
  const picks = [...kept, ...fresh].sort(byKickoff);
  return { ...summarise(picks), short: wanted - picks.length };
}

// "Spread bet types": take the best pick each time, but every bet type already on the slip makes the next one of that
// type 15% less attractive, so a slip is not six Over 1.5s in a row (one bad scoreline would sink all of them).
function spreadPick(ranked, count, kept = []) {
  const used = new Map(), left = [...ranked], out = [];
  for (const c of kept) used.set(c.type, (used.get(c.type) || 0) + 1);
  while (out.length < count && left.length) {
    let bi = 0, bs = -Infinity;
    left.forEach((x, i) => { const sc = x.s * Math.pow(0.85, used.get(x.c.type) || 0); if (sc > bs) { bs = sc; bi = i; } });
    const [x] = left.splice(bi, 1);
    out.push(x.c); used.set(x.c.type, (used.get(x.c.type) || 0) + 1);
  }
  return out;
}

// "Build another": like buildSlip, but nudges the ranking harder each try until the slip differs from the one on screen.
export function buildDifferent(pool, options, previous = []) {
  const key = (picks) => picks.map((c) => c.fixtureId + c.type + c.pick).sort().join("|");
  const before = key(previous);
  let slip;
  for (let i = 0; i < 6; i++) { slip = buildSlip(pool, { ...options, jitter: Math.min(0.4, 0.12 + i * 0.06) }); if (key(slip.picks) !== before) break; }
  return slip;
}

// Replace one pick with the best pick from a match that is not already on the slip (or in `skip`). null if there is none.
export function swapPick(pool, picks, index, options = {}) {
  if (!picks[index]) return null;
  const now = options.now ?? Date.now();
  const skip = new Set([...(options.skip || []), ...picks.map((c) => c.fixtureId)]);
  const next = rankedBest(pool, { ...options, jitter: 0, skip, now })[0];
  return next ? summarise([...picks.slice(0, index), ...picks.slice(index + 1), next.c].sort(byKickoff)) : null;
}

// When a slip can't be filled, the smallest change that would fill it: { label, patch } (patch is merged into the
// settings), or null if nothing helps. Tried in order: lower the minimum odds, all leagues, all bet types, a riskier level.
export function relaxSuggestion(pool, options) {
  const wanted = Math.max(MIN_GAMES, Math.round(options.games ?? 2));
  const have = buildSlip(pool, options).picks.length;
  if (have >= wanted) return null;
  const order = Object.keys(RISKS), next = order[order.indexOf(options.risk || "safe") + 1];
  const steps = [];
  if (options.minOdds > ODDS_RANGE.min) steps.push({ label: "Lower the minimum odds to " + ODDS_RANGE.min.toFixed(2), patch: { minOdds: ODDS_RANGE.min } });
  if (options.leagues?.length) steps.push({ label: "Use all leagues", patch: { leagues: [] } });
  if ((options.types?.length ?? BET_TYPES.length) < BET_TYPES.length) steps.push({ label: "Use every bet type", patch: { types: BET_TYPES.map((t) => t.id) } });
  if (Number.isFinite(options.minChance)) steps.push({ label: "Use the risk level's own minimum chance", patch: { minChance: null } });
  if (next) steps.push({ label: "Switch to " + RISKS[next].label, patch: { risk: next } });
  let best = null;
  for (const step of steps) { // the first single change that fills the slip, else the one that adds the most
    const n = buildSlip(pool, { ...options, ...step.patch, locked: options.locked }).picks.length;
    if (n >= wanted) return step;
    if (n > have && (!best || n > best.n)) best = { ...step, n };
  }
  return best ? { label: best.label, patch: best.patch } : null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Build by target odds: "the most likely slip of 4 games that pays 5.00". options.count is the exact number of games
// (left out = any number). Every match is skipped or gives one pick; for each (number of picks, odds step) only the most
// likely partial slip is kept. Total odds from 95% to 110% of the target count as reaching it. When nothing does, the
// closest slip with that number of games is returned with hitTarget false.
export const TARGET_ODDS = [3, 5, 10, 20, 50];
// options.styled: each style has its own shape (Balanced carries one 48-62% pick, Risky one under 48%), and a style that
// can't reach the odds moves up to the next one (usedRisk says which). options.jitter varies which near-equal slip wins.
export function buildForTarget(pool, options = {}) {
  if (!options.styled || Number.isFinite(options.minChance)) return solveTarget(pool, options);
  const levels = Object.keys(RISKS), from = Math.max(0, levels.indexOf(options.risk || "safe"));
  let first = null;
  for (const risk of levels.slice(from)) {
    const lead = risk === "balanced" ? (c) => c.p >= RISKS.balanced.minP && c.p < RISKS.safe.minP : risk === "risky" ? (c) => c.p < RISKS.balanced.minP : null;
    let slip = solveTarget(pool, { ...options, risk, lead });
    if (!slip.hitTarget && lead) slip = solveTarget(pool, { ...options, risk }); // no match offers this style's pick today
    if (slip.hitTarget) return risk === levels[from] ? slip : { ...slip, usedRisk: risk };
    first ||= slip;
  }
  // Still out of reach: allow long shots, so the chosen games and total are honoured (the screen says so).
  const longShots = solveTarget(pool, { ...options, risk: "risky", minChance: 0.05 });
  return longShots.hitTarget ? { ...longShots, usedRisk: "longshot" } : first;
}
function solveTarget(pool, options) {
  const target = Math.max(2, Number(options.targetOdds) || 10), now = options.now ?? Date.now();
  const rule = RISKS[options.risk] || RISKS.safe, floor = Number.isFinite(options.minChance) ? options.minChance : rule.minP;
  const types = options.types || BET_TYPES.map((t) => t.id), minOdds = options.styled ? 1.01 : options.minOdds ?? ODDS_RANGE.default; // the chosen total sets each price
  const kept = (options.locked || []).filter((c) => startsLater(c, now)).slice(0, MAX_GAMES);
  const count = Number.isFinite(options.count) ? Math.max(MIN_GAMES, kept.length, Math.min(MAX_GAMES, options.count)) : null;
  const most = count ?? MAX_GAMES;
  const taken = new Set([...(options.skip || []), ...kept.map((c) => c.fixtureId)]);
  const logT = Math.log(target), STEP = 0.004;
  const states = new Map();
  const lead = options.lead || null, jitter = options.jitter || 0, rng = options.rng || Math.random;
  const put = (map, st) => { const k = st.picks.length + "|" + Math.round(st.lo / STEP) + "|" + st.led, have = map.get(k); if (!have || st.w > have.w) map.set(k, st); };
  put(states, { picks: kept, lo: kept.reduce((t, c) => t + Math.log(c.odds), 0), lp: kept.reduce((t, c) => t + Math.log(c.p), 0), w: 0, led: !lead || kept.some(lead) });
  const matches = [], atOdds = new Map(); // odds -> the candidates with that price
  for (const { fx, prediction } of pool) {
    if (taken.has(fx.fixture?.id) || (options.leagues?.length && !options.leagues.includes(fx.league?.id)) || Date.parse(fx.fixture?.date) <= now + START_BUFFER_MS) continue;
    const fits = candidatesFor(prediction, fx, types).filter((c) => c.p >= floor && c.odds >= minOdds);
    matches.push(fits);
    for (const c of fits) (atOdds.get(c.odds) || atOdds.set(c.odds, []).get(c.odds)).push(c);
  }
  // Picks at the same price are interchangeable apart from their chance, so only the likeliest few at each are tried.
  const useful = new Set([...atOdds.values()].flatMap((list) => list.sort((a, b) => b.p - a.p).slice(0, MAX_GAMES * 2)));
  for (const all of matches) {
    const fits = all.filter((c) => useful.has(c));
    if (!fits.length) continue;
    const noise = new Map(fits.map((c) => [c, jitter ? (rng() - 0.5) * jitter : 0]));
    for (const st of [...states.values()]) {
      if (st.picks.length >= most || st.lo > logT + 1) continue;
      for (const c of fits) put(states, { picks: [...st.picks, c], lo: st.lo + Math.log(c.odds), lp: st.lp + Math.log(c.p), w: st.w + Math.log(c.p) + noise.get(c), led: st.led || lead(c) });
    }
  }
  const all = [...states.values()].filter((st) => st.picks.length >= MIN_GAMES);
  const ok = all.filter((st) => st.led && (count === null || st.picks.length === count) && Math.exp(st.lo) >= target * 0.95 && Math.exp(st.lo) <= target * 1.1);
  const gap = (st) => Math.abs(st.lo - logT);
  const size = count ?? 0;
  const best = ok.sort((a, b) => b.w - a.w)[0];
  // Closest: the right number of games first (or as near as the matches allow), then the nearest odds.
  const pickFrom = best || all.sort((a, b) => (count === null ? 0 : Math.abs(a.picks.length - size) - Math.abs(b.picks.length - size)) || gap(a) - gap(b) || b.lp - a.lp)[0];
  const picks = pickFrom ? [...pickFrom.picks].sort(byKickoff) : [];
  return { ...summarise(picks), short: count === null ? 0 : count - picks.length, targetOdds: target, hitTarget: Boolean(best) };
}

// The least likely pick on a slip, or -1 when there is nothing to compare (fewer than three picks).
export const weakestIndex = (picks) => (picks.length < 3 ? -1 : picks.reduce((w, c, i) => (c.p < picks[w].p ? i : w), 0));

// Replace the weakest pick with the most likely pick from a match that is not on the slip, if one is more likely than it.
export function strengthen(pool, picks, options = {}) {
  const w = weakestIndex(picks);
  if (w < 0) return null;
  const now = options.now ?? Date.now();
  const skip = new Set([...(options.skip || []), ...picks.map((c) => c.fixtureId)]);
  const floor = Number.isFinite(options.minChance) ? options.minChance : (RISKS[options.risk] || RISKS.safe).minP;
  let best = null;
  for (const { fx, prediction } of pool) {
    if (skip.has(fx.fixture?.id) || (options.leagues?.length && !options.leagues.includes(fx.league?.id)) || Date.parse(fx.fixture?.date) <= now + START_BUFFER_MS) continue;
    for (const c of candidatesFor(prediction, fx, options.types || BET_TYPES.map((t) => t.id))) {
      if (c.p > picks[w].p && c.p >= floor && c.odds >= (options.minOdds ?? ODDS_RANGE.default) && (!best || c.p > best.p)) best = c;
    }
  }
  return best ? summarise([...picks.slice(0, w), ...picks.slice(w + 1), best].sort(byKickoff)) : null;
}

// Brings the picks on screen up to date with freshly loaded matches. A pick is never swapped silently (the person may
// already have placed it): it is marked "started" after kick-off, or "changed" when the model no longer offers it.
export function refreshPicks(pool, picks, now = Date.now()) {
  const byId = new Map(pool.map((m) => [m.fx.fixture?.id, m]));
  return picks.map((c) => {
    const found = byId.get(c.fixtureId);
    const fx = found?.fx || c.fx;
    if (Date.parse(fx.fixture?.date) <= now) return { ...c, fx, status: "started" };
    // The server stops listing a match 5 minutes before kick-off. That is not a changed prediction.
    if (!found && Date.parse(fx.fixture?.date) <= now + START_BUFFER_MS) return c;
    const fresh = found && candidatesFor(found.prediction, fx, [c.type]).find((x) => x.pick === c.pick);
    return fresh ? { ...fresh, status: undefined } : { ...c, fx, status: "changed" };
  });
}

export const returnsFor = (stake, totalOdds) => r2(stake * totalOdds);
export function slipTier(winChance) {
  return winChance >= 0.55 ? { id: "high", label: "High probability slip" } : winChance >= 0.25 ? { id: "mid", label: "Balanced slip" } : { id: "low", label: "Long shot" };
}

import { fitsScore } from "./metrics.js";
