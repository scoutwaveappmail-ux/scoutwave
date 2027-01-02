// Attack/defence ratings for ratings-v4. Pure functions, no network, server-only.
// Unlike the league table (poisson-v2) this is opponent-adjusted, weights recent matches more and carries
// over into a new season. Unlike ratings-v3 the settings were chosen on real results (docs/MODEL_V4.md).
const DAY = 86400000;
export const FIT = Object.freeze({ halfLifeDays: 365, ridge: 8, iterations: 30, maxAgeDays: 1100, newTeamAttack: 0.88, newTeamDefence: 1.12 });

// matches: [{ date (ms), home, away, hg, ag }]. Only matches before `now` are used (no hindsight).
export function fitStrengths(matches, now = Date.now(), options = {}) {
  const o = { ...FIT, ...options };
  const ms = matches.filter((m) => Number.isFinite(m.hg) && Number.isFinite(m.ag) && m.date < now && now - m.date <= o.maxAgeDays * DAY);
  if (!ms.length) return null;
  const index = new Map(), games = [];
  const id = (t) => { let i = index.get(t); if (i === undefined) { i = games.length; index.set(t, i); games.push(0); } return i; };
  const h = ms.map((m) => id(m.home)), a = ms.map((m) => id(m.away));
  const w = ms.map((m) => Math.exp((-Math.LN2 * (now - m.date)) / (o.halfLifeDays * DAY)));
  const n = games.length, K = ms.length;
  for (let k = 0; k < K; k++) { games[h[k]]++; games[a[k]]++; }
  // A side with little history is pulled toward a slightly weak team (usually newly promoted), not the average.
  const newness = games.map((g) => Math.max(0, 1 - g / 20));
  const priorA = newness.map((v) => 1 - v * (1 - o.newTeamAttack)), priorD = newness.map((v) => 1 - v * (1 - o.newTeamDefence));
  const A = Float64Array.from(priorA), D = Float64Array.from(priorD);
  let W = 0, HG = 0, AG = 0;
  for (let k = 0; k < K; k++) { W += w[k]; HG += w[k] * ms[k].hg; AG += w[k] * ms[k].ag; }
  let homeRate = HG / W || 1.4, awayRate = AG / W || 1.1;
  const num = new Float64Array(n), den = new Float64Array(n);
  for (let it = 0; it < o.iterations; it++) {
    // attack, then defence with the new attacks (alternating updates converge; simultaneous ones can oscillate)
    for (let i = 0; i < n; i++) { num[i] = o.ridge * priorA[i]; den[i] = o.ridge; }
    for (let k = 0; k < K; k++) {
      num[h[k]] += w[k] * ms[k].hg; den[h[k]] += w[k] * homeRate * D[a[k]];
      num[a[k]] += w[k] * ms[k].ag; den[a[k]] += w[k] * awayRate * D[h[k]];
    }
    for (let i = 0; i < n; i++) A[i] = num[i] / den[i];
    for (let i = 0; i < n; i++) { num[i] = o.ridge * priorD[i]; den[i] = o.ridge; }
    for (let k = 0; k < K; k++) {
      num[a[k]] += w[k] * ms[k].hg; den[a[k]] += w[k] * homeRate * A[h[k]];
      num[h[k]] += w[k] * ms[k].ag; den[h[k]] += w[k] * awayRate * A[a[k]];
    }
    for (let i = 0; i < n; i++) D[i] = num[i] / den[i];
    let eh = 0, ea = 0;
    for (let k = 0; k < K; k++) { eh += w[k] * A[h[k]] * D[a[k]]; ea += w[k] * A[a[k]] * D[h[k]]; }
    homeRate = HG / eh || homeRate; awayRate = AG / ea || awayRate;
  }
  const team = (t) => { const i = index.get(t); return i === undefined ? { attack: o.newTeamAttack, defence: o.newTeamDefence, games: 0 } : { attack: A[i], defence: D[i], games: games[i] }; };
  return { homeRate, awayRate, n: K, team };
}
