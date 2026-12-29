// A source can leave a match as "not started" or "live" long after it ended. Such rows take the result from another
// source. Paired only when BOTH team names and the kick-off time agree; the row keeps its own id and league.
const DONE = new Set(["FT", "AET", "PEN"]);
const OFF = new Set(["PST", "CANC", "ABD", "AWD", "WO"]);
const scored = (fx) => DONE.has(fx.fixture?.status?.short) && fx.goals?.home != null && fx.goals?.away != null;

export const missingResult = (fx, now = Date.now()) =>
  now - Date.parse(fx.fixture?.date) > 2.5 * 3600_000 && !OFF.has(fx.fixture?.status?.short) && !scored(fx);

const plain = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\b(fc|afc|cf|sc)\b/g, "").replace(/[^a-z0-9]/g, "");
const keyOf = (fx) => plain(fx.teams?.home?.name) + "|" + plain(fx.teams?.away?.name);

export function fillScores(rows, others) {
  const results = new Map(others.filter(scored).map((fx) => [keyOf(fx), fx]));
  return rows.map((fx) => {
    if (!missingResult(fx)) return fx;
    const hit = results.get(keyOf(fx));
    if (!hit || Math.abs(Date.parse(hit.fixture.date) - Date.parse(fx.fixture.date)) > 15 * 60_000) return fx;
    return {
      ...fx,
      fixture: { ...fx.fixture, status: hit.fixture.status },
      goals: hit.goals,
      score: hit.score,
      teams: { home: { ...fx.teams.home, winner: hit.teams.home.winner }, away: { ...fx.teams.away, winner: hit.teams.away.winner } },
    };
  });
}
