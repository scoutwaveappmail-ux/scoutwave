// Data providers give the same match different ids and slightly different team names. This finds a stored
// prediction by both teams and the kick-off time, and answers only when exactly one fits.
const EXTRA = new Set(["fc", "cf", "sc", "afc", "fk", "club"]);
const words = (name) => String(name || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && !EXTRA.has(w));
const squad = (w) => w.filter((x) => /^(u\d\d|w|women|ladies|ii|iii|b|reserves)$/.test(x)).join();

export function sameTeam(a, b) {
  const x = words(a), y = words(b);
  if (!x.length || !y.length || squad(x) !== squad(y)) return false; // a youth or women's side is a different team
  const [few, many] = x.length <= y.length ? [x, y] : [y, x];
  return few.every((w) => many.includes(w));
}

export function sameMatch(fx, stored) {
  const at = Date.parse(fx?.fixture?.date);
  const hits = stored.filter((m) => Math.abs(Date.parse(m.kickoff) - at) <= 3 * 3600000 && sameTeam(fx.teams?.home?.name, m.home?.name) && sameTeam(fx.teams?.away?.name, m.away?.name));
  return hits.length === 1 ? hits[0] : null;
}
