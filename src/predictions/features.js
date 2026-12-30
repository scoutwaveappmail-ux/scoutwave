// Training features, one row per match, from earlier matches only. Pure functions.
// matches: the shape matchesFrom() in ratings.js returns.
const DAY = 86400000, FINISHED_AFTER = 3 * 3600000;
const ELO_START = 1500, ELO_K = 20, ELO_HOME = 60;

export function buildFeatures(matches) {
  const sorted = [...matches].sort((a, b) => a.date - b.date);
  const teams = new Map();
  const meetings = new Map(); // pair of team ids -> their earlier matches
  const pair = (x, y) => [x, y].sort().join(":");
  const team = (id) => teams.get(id) || teams.set(id, { elo: ELO_START, last: [], home: [], away: [], played: null }).get(id);
  const expected = (h, a) => 1 / (1 + 10 ** ((a.elo - h.elo - ELO_HOME) / 400));
  const mean = (list, f) => (list.length ? list.reduce((s, x) => s + f(x), 0) / list.length : null);

  const learn = (m) => {
    const h = team(m.home), a = team(m.away);
    const result = m.hg > m.ag ? 1 : m.hg === m.ag ? 0.5 : 0;
    const margin = Math.log2(Math.max(1, Math.abs(m.hg - m.ag)) + 1); // bigger wins move ratings more
    const move = ELO_K * margin * (result - expected(h, a));
    h.elo += move; a.elo -= move;
    meetings.set(pair(m.home, m.away), [...(meetings.get(pair(m.home, m.away)) || []), m].slice(-5));
    h.home = [...h.home, { pts: m.hg > m.ag ? 3 : m.hg === m.ag ? 1 : 0 }].slice(-5);
    a.away = [...a.away, { pts: m.ag > m.hg ? 3 : m.hg === m.ag ? 1 : 0 }].slice(-5);
    for (const [t, gf, ga] of [[h, m.hg, m.ag], [a, m.ag, m.hg]]) {
      t.last = [...t.last, { gf, ga, pts: gf > ga ? 3 : gf === ga ? 1 : 0 }].slice(-5);
      t.played = m.date;
    }
  };

  let done = 0;
  return sorted.map((m) => {
    // Learn only from matches that had finished before this kick-off.
    while (done < sorted.length && sorted[done].date + FINISHED_AFTER <= m.date) learn(sorted[done++]);
    const side = (id) => {
      const t = team(id);
      return { elo: t.elo, points: mean(t.last, (x) => x.pts), gf: mean(t.last, (x) => x.gf), ga: mean(t.last, (x) => x.ga), rest: t.played === null ? null : (m.date - t.played) / DAY,
        blank: mean(t.last, (x) => (x.gf === 0 ? 1 : 0)), clean: mean(t.last, (x) => (x.ga === 0 ? 1 : 0)) };
    };
    const h = side(m.home), a = side(m.away);
    const met = meetings.get(pair(m.home, m.away)) || [];
    const goalsOf = (x, id) => (x.home === id ? x.hg : x.ag);
    return {
      match: m,
      features: {
        eloHome: h.elo, eloAway: a.elo, eloExpected: expected(h, a),
        formHome: h.points, formAway: a.points, scoredHome: h.gf, scoredAway: a.gf,
        concededHome: h.ga, concededAway: a.ga, restHome: h.rest, restAway: a.rest,
        venueFormHome: mean(team(m.home).home, (x) => x.pts), venueFormAway: mean(team(m.away).away, (x) => x.pts),
        blankHome: h.blank, blankAway: a.blank, cleanHome: h.clean, cleanAway: a.clean,
        h2hGames: met.length, h2hGoalDiff: mean(met, (x) => goalsOf(x, m.home) - goalsOf(x, m.away)),
      },
    };
  });
}
