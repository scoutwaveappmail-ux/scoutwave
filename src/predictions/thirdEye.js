// "Third Eye": a second opinion on the model's pick, from simple signals looked at one by one. It never changes the
// percentages or the pick (nothing here has been back-tested); when most signals point elsewhere it lowers confidence.
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const side = (diff, margin) => (diff > margin ? "home" : diff < -margin ? "away" : "draw");

// Elo from this season's finished matches, oldest first. 60 points of home advantage, K = 24.
export function eloRatings(matches) {
  const r = new Map(), n = new Map();
  for (const m of [...matches].sort((a, b) => a.date - b.date)) {
    const h = r.get(m.home) ?? 1500, a = r.get(m.away) ?? 1500;
    const expected = 1 / (1 + 10 ** ((a - h - 60) / 400));
    const change = 24 * ((m.hg > m.ag ? 1 : m.hg < m.ag ? 0 : 0.5) - expected);
    r.set(m.home, h + change); r.set(m.away, a - change);
    for (const id of [m.home, m.away]) n.set(id, (n.get(id) || 0) + 1);
  }
  return { rating: r, games: n };
}

const venuePpg = (row, v) => {
  const s = row?.[v];
  return s && num(s.played) >= 3 && s.win !== undefined && s.draw !== undefined ? (3 * num(s.win) + num(s.draw)) / num(s.played) : null;
};
const goalDiff = (row) => {
  const played = num(row?.home?.played) + num(row?.away?.played);
  return played ? ["home", "away"].reduce((s, v) => s + num(row[v]?.goals?.for) - num(row[v]?.goals?.against), 0) / played : null;
};
const formPpg = (letters) => (letters?.length >= 3 ? letters.slice(-5).reduce((s, l) => s + (l === "W" ? 3 : l === "D" ? 1 : 0), 0) / letters.slice(-5).length : null);

export function thirdEye({ pick, homeId, awayId, rows = [], form = {}, matches = null, now = Date.now() }) {
  const home = rows?.find((r) => r?.team?.id === homeId), away = rows?.find((r) => r?.team?.id === awayId);
  const checks = [];
  const add = (label, a, b, margin) => { if (a !== null && b !== null) checks.push({ label, leans: side(a - b, margin) }); };
  add("Home and away record", venuePpg(home, "home"), venuePpg(away, "away"), 0.35);
  add("Recent form", formPpg(form.home), formPpg(form.away), 0.4);
  add("Goal difference", goalDiff(home), goalDiff(away), 0.35);
  const played = (matches || []).filter((m) => m.date < now);
  const elo = eloRatings(played);
  if (elo.games.get(homeId) >= 5 && elo.games.get(awayId) >= 5) add("Elo rating", elo.rating.get(homeId) + 60, elo.rating.get(awayId), 60);
  const meetings = played.filter((m) => (m.home === homeId && m.away === awayId) || (m.home === awayId && m.away === homeId));
  if (meetings.length) {
    const goals = (id) => meetings.reduce((s, m) => s + (m.home === id ? m.hg : m.ag), 0) / meetings.length;
    add("Head-to-head this season", goals(homeId), goals(awayId), 0.5);
  }
  if (checks.length < 2) return null;
  const agree = checks.filter((c) => c.leans === pick).length;
  // For a home or away pick only the opposite side counts against it; a level signal is neutral.
  const against = checks.filter((c) => c.leans !== pick && (pick === "draw" || c.leans !== "draw")).length;
  const verdict = against >= 2 && against > agree ? "caution" : against === 0 && agree >= 2 ? "backs" : "mixed";
  return { verdict, agree, total: checks.length, checks };
}

export const lowerConfidence = (c) => (c === "high" ? "medium" : "low");
