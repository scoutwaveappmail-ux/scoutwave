// Bookmaker odds as probabilities (benchmark).


// ---------------------------------------------------------------------------
// Odds: bookmaker prices -> probabilities with the margin removed (benchmark + edge)
// ---------------------------------------------------------------------------
const noVig = (odds) => {
  const inv = Object.fromEntries(Object.entries(odds).map(([k, o]) => [k, 1 / o]));
  const total = Object.values(inv).reduce((s, v) => s + v, 0);
  return Object.fromEntries(Object.entries(inv).map(([k, v]) => [k, v / total]));
};
const decimal = (v) => { const n = Number(v); return Number.isFinite(n) && n > 1 ? n : null; };

export function parseOdds(item) {
  const book = item?.bookmakers?.[0];
  if (!book) return null;
  const bet = (id) => book.bets?.find((b) => b.id === id)?.values || [];
  const pick = (values, name) => decimal(values.find((v) => String(v.value).toLowerCase() === name)?.odd);
  const x2 = bet(1), ou = bet(5), bt = bet(8);
  const out = { bookmaker: book.name || "" };
  const h = pick(x2, "home"), d = pick(x2, "draw"), a = pick(x2, "away");
  if (h && d && a) out.x12 = { home: h, draw: d, away: a };
  const over = decimal(ou.find((v) => String(v.value).toLowerCase() === "over 2.5")?.odd), under = decimal(ou.find((v) => String(v.value).toLowerCase() === "under 2.5")?.odd);
  if (over && under) out.ou25 = { over, under };
  const yes = pick(bt, "yes"), no = pick(bt, "no");
  if (yes && no) out.btts = { yes, no };
  return out.x12 || out.ou25 || out.btts ? out : null;
}

export function marketProbs(odds) {
  const probs = {};
  if (odds.x12) Object.assign(probs, noVig(odds.x12));
  if (odds.ou25) probs.over25 = noVig(odds.ou25).over;
  if (odds.btts) probs.btts = noVig(odds.btts).yes;
  return probs;
}

// Edge = our probability minus the market's. Kelly is recorded as analysis for the admin only
// (a quarter of full Kelly); it is never shown in the app, which does not give betting advice.
export function valueAnalysis(exact, odds) {
  const market = marketProbs(odds);
  const rows = [];
  const add = (market_, label, ours, theirs, price) => {
    if (!Number.isFinite(theirs) || !price) return;
    const edge = ours - theirs;
    const kelly = Math.max(0, (ours * price - 1) / (price - 1)) * 0.25;
    rows.push({ market: market_, pick: label, ours: +ours.toFixed(4), market_p: +theirs.toFixed(4), odds: price, edge: +edge.toFixed(4), kelly25: +kelly.toFixed(4) });
  };
  if (odds.x12) for (const k of ["home", "draw", "away"]) add("1x2", k, exact[k], market[k], odds.x12[k]);
  if (odds.ou25) { add("ou25", "over", exact.over25, market.over25, odds.ou25.over); add("ou25", "under", 1 - exact.over25, 1 - market.over25, odds.ou25.under); }
  if (odds.btts) { add("btts", "yes", exact.btts, market.btts, odds.btts.yes); add("btts", "no", 1 - exact.btts, 1 - market.btts, odds.btts.no); }
  return { bookmaker: odds.bookmaker, rows, bestEdge: rows.reduce((m, r) => Math.max(m, r.edge), 0) };
}

// ---------------------------------------------------------------------------
// Optional: DeepSeek writes one or two plain sentences about numbers it is given.
// Model ids per DeepSeek's API docs: "deepseek-v4-pro" (flagship) and "deepseek-flash". The old "deepseek-chat" /
// "deepseek-reasoner" names are retired. Thinking mode is on by default for these models, so it is switched off here:
// a 45-word note needs no reasoning, and thinking tokens would eat the max_tokens budget and slow every run.
// ---------------------------------------------------------------------------
export const clean = (s, n = 60) => String(s || "").replace(/[^\p{L}\p{N} .'&-]/gu, "").slice(0, n);
