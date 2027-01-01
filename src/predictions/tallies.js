// Corners and cards from past match statistics. Pure: no requests, no storage.
// Expected total = each side's own average blended with what its opponent allows; the chance of going over the
// line uses a Poisson curve. The lines are conventional and the method has not been back-tested.
export const LINES = { corners: 9.5, cards: 3.5 };
export const MIN_GAMES = 5;
export const RECENT = 10;

// One /fixtures?ids= item -> { h, a, hc, ac, hk, ak } (team ids, corners, yellow + red cards), or null without data.
export function tallyOf(item) {
  const h = item?.teams?.home?.id, a = item?.teams?.away?.id;
  const side = (id) => {
    const list = (item?.statistics || []).find((s) => s.team?.id === id)?.statistics;
    if (!list?.length) return null;
    const value = (type) => list.find((s) => s.type === type)?.value;
    const corners = value("Corner Kicks");
    // The service writes "none" as null for cards, so a side counts only once its corners are a number.
    if (corners === null || corners === undefined || !Number.isFinite(Number(corners))) return null;
    return { corners: Number(corners), cards: (Number(value("Yellow Cards")) || 0) + (Number(value("Red Cards")) || 0) };
  };
  const x = side(h), y = side(a);
  return x && y ? { h, a, hc: x.corners, ac: y.corners, hk: x.cards, ak: y.cards } : null;
}

const overChance = (mean, line) => {
  let term = Math.exp(-mean), under = 0;
  for (let k = 0; k <= Math.floor(line); k++) { under += term; term *= mean / (k + 1); }
  return Math.round((1 - under) * 100);
};

// tallies: finished matches, newest first. -> { corners?, cards? } as { total, over, expected, games }.
export function tallyPicks(tallies, homeId, awayId) {
  const recent = (id) => tallies.filter((t) => t && (t.h === id || t.a === id)).slice(0, RECENT);
  const home = recent(homeId), away = recent(awayId);
  const games = Math.min(home.length, away.length);
  if (games < MIN_GAMES) return {};
  const mean = (list, id, mine, theirs, own) => list.reduce((s, t) => s + ((t.h === id) === own ? t[mine] : t[theirs]), 0) / list.length;
  const out = {};
  for (const [market, mine, theirs] of [["corners", "hc", "ac"], ["cards", "hk", "ak"]]) {
    const side = (list, id, other, otherId) => (mean(list, id, mine, theirs, true) + mean(other, otherId, mine, theirs, false)) / 2;
    const expected = side(home, homeId, away, awayId) + side(away, awayId, home, homeId);
    out[market] = { total: LINES[market], over: overChance(expected, LINES[market]), expected: Math.round(expected * 10) / 10, games };
  }
  return out;
}
