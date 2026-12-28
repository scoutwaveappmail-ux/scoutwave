// Backup sources number competitions their own way. For the main ones, use API-Football's id and name, so ordering,
// grouping, favourites and league pages treat them as the same competition. Exact name AND country only: anything
// unsure keeps the source's own id.
const LEAGUES = [
  [39, "Premier League", "England"], [40, "Championship", "England"], [45, "FA Cup", "England"],
  [140, "La Liga", "Spain", "LaLiga", "Primera Division"], [135, "Serie A", "Italy"], [78, "Bundesliga", "Germany"],
  [61, "Ligue 1", "France"], [88, "Eredivisie", "Netherlands"], [94, "Primeira Liga", "Portugal", "Liga Portugal"],
  [2, "UEFA Champions League", "World"], [3, "UEFA Europa League", "World"], [848, "UEFA Europa Conference League", "World", "UEFA Conference League"],
  [399, "NPFL", "Nigeria", "Professional Football League"],
];
const plain = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const BY_KEY = new Map();
for (const [id, name, country, ...aliases] of LEAGUES) {
  for (const n of [name, ...aliases]) {
    // UEFA names are unique, so whatever the source gives as their country is fine.
    BY_KEY.set(plain(n) + "|" + (country === "World" ? "" : plain(country)), { id, name, country });
  }
}

export function sameLeague(fx) {
  const l = fx?.league;
  if (!l) return fx;
  const hit = BY_KEY.get(plain(l.name) + "|" + plain(l.country)) || BY_KEY.get(plain(l.name) + "|");
  return hit ? { ...fx, league: { ...l, ...hit } } : fx;
}
