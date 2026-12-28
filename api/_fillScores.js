// A source can leave a match as "not started" or "live" long after it ended. Such rows take the result from another
// source. Paired the same way grading pairs matches (team names and kick-off time); the row keeps its own id and league.
import { matchBackup } from "./_predict.js";

const DONE = new Set(["FT", "AET", "PEN"]);
const OFF = new Set(["PST", "CANC", "ABD", "AWD", "WO"]);
const scored = (fx) => DONE.has(fx.fixture?.status?.short) && fx.goals?.home != null && fx.goals?.away != null;

export const missingResult = (fx, now = Date.now()) =>
  now - Date.parse(fx.fixture?.date) > 2.5 * 3600_000 && !OFF.has(fx.fixture?.status?.short) && !scored(fx);

export function fillScores(rows, others) {
  const finished = others.filter(scored);
  return rows.map((fx) => {
    if (!missingResult(fx)) return fx;
    const hit = matchBackup({ home_name: fx.teams?.home?.name, away_name: fx.teams?.away?.name, kickoff: fx.fixture?.date }, finished);
    if (!hit) return fx;
    return {
      ...fx,
      fixture: { ...fx.fixture, status: hit.fixture.status },
      goals: hit.goals,
      score: hit.score,
      teams: { home: { ...fx.teams.home, winner: hit.teams.home.winner }, away: { ...fx.teams.away, winner: hit.teams.away.winner } },
    };
  });
}
