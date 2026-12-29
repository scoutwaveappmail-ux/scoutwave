import { withFinalScore, userTimezone } from "../utils/fixtures.js";
import { publicText } from "../utils/errors.js";

const BASE_URL = "/api/football";
const REQUEST_TIMEOUT_MS = 12000;

// Caching: provider requests are scarce, so answers live in memory (this page load; identical in-flight requests are
// shared), sessionStorage (this tab) and localStorage (slow data). Failures are never cached; live data is never
// served stale; finished matches stop being re-fetched.
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const TTL_MS = {
  fixtures: 30_000,
  "fixtures/events": 30_000,
  "fixtures/lineups": 30_000,
  "fixtures/statistics": 30_000,
  "fixtures/players": 30_000,
  odds: 30_000,
  standings: 10 * MIN,
  "fixtures/headtohead": 6 * HOUR,
  "fixtures/rounds": 6 * HOUR,
  "teams/statistics": HOUR,
  "players/topscorers": HOUR,
  "players/topassists": HOUR,
  "players/topyellowcards": HOUR,
  "players/topredcards": HOUR,
  leagues: DAY,
  teams: DAY,
  "teams/seasons": DAY,
  coachs: DAY,
  players: DAY,
  "players/squads": DAY,
  "players/seasons": DAY,
  "players/profiles": DAY,
  trophies: DAY,
  transfers: DAY,
  // venues: one year
  venues: 365 * DAY,
};
const DEFAULT_TTL_MS = 10 * MIN;
const MAX_CACHE_ENTRIES = 300;

// Persisted across sessions (localStorage); the rest use the per-tab cache.
const LOCAL_ENDPOINTS = new Set(["venues", "players", "players/squads", "players/seasons", "players/profiles", "trophies", "transfers"]);
// Slow endpoints that may be shown up to 6 h old while refreshing.
const STALE_OK = new Set(["leagues", "teams", "teams/seasons", "coachs", "teams/statistics", "fixtures/headtohead", "fixtures/rounds",
  "players/topscorers", "players/topassists", "players/topyellowcards", "players/topredcards"]);
const STALE_MAX_MS = 6 * HOUR;
const LOCAL_BUDGET_CHARS = 2_000_000;
const LOW_END_LOCAL_BUDGET_CHARS = 800_000;
const lowEnd = () => typeof document !== "undefined" && !!document.documentElement?.dataset?.lowend;
const ultraLow = () => typeof document !== "undefined" && document.documentElement?.dataset?.lowend === "2";
const MAX_ENTRY_CHARS = 250_000;
const ULTRA_LOW_ENTRY_CHARS = 90_000;      // 1 GB phones: don't keep very large responses at all
const ULTRA_LOW_LOCAL_BUDGET_CHARS = 300_000;

const SETTLED = new Set(["FT", "AET", "PEN"]);
const finishedIds = new Set(); // fixtures known to be over: their detail never changes

const cache = new Map();
const inflight = new Map();

const PREFIX = "scoutwave.fb.v2.";

function storageFor(endpoint) {
  try {
    return LOCAL_ENDPOINTS.has(endpoint) ? window.localStorage : window.sessionStorage;
  } catch {
    return null; // blocked (private mode / disabled storage)
  }
}

const endpointOfKey = (key) => key.slice(0, key.indexOf("?"));

function readStored(key) {
  const store = storageFor(endpointOfKey(key));
  if (!store) return null;
  try {
    const raw = store.getItem(PREFIX + key);
    if (!raw) return null;
    const entry = JSON.parse(raw);
    if (!entry || typeof entry.at !== "number" || typeof entry.ttl !== "number" || entry.data === undefined) {
      store.removeItem(PREFIX + key);
      return null;
    }
    return entry;
  } catch {
    return null;
  }
}

function ownKeys(store) {
  const out = [];
  for (let i = 0; i < store.length; i++) {
    const name = store.key(i);
    if (name && name.startsWith(PREFIX)) out.push(name);
  }
  return out;
}

// Drop the oldest entries until about `fraction` of ours is gone.
function pruneStore(store, fraction = 0.5) {
  try {
    const rows = ownKeys(store).map((name) => {
      let at = 0;
      try { at = JSON.parse(store.getItem(name))?.at || 0; } catch { /* corrupt: treat as oldest */ }
      return [name, at];
    }).sort((a, b) => a[1] - b[1]);
    rows.slice(0, Math.max(1, Math.ceil(rows.length * fraction))).forEach(([name]) => store.removeItem(name));
  } catch {
    // Nothing more we can do.
  }
}

function storedChars(store) {
  let total = 0;
  try { ownKeys(store).forEach((name) => { total += (store.getItem(name) || "").length; }); } catch { /* ignore */ }
  return total;
}

function writeStored(key, entry) {
  const store = storageFor(endpointOfKey(key));
  if (!store) return;
  let raw;
  try { raw = JSON.stringify(entry); } catch { return; }
  if (raw.length > (ultraLow() ? ULTRA_LOW_ENTRY_CHARS : MAX_ENTRY_CHARS)) return;
  try {
    // The long-lived tier gets a size budget so it can never crowd out the site's other storage.
    if (store === window.localStorage && storedChars(store) + raw.length > (ultraLow() ? ULTRA_LOW_LOCAL_BUDGET_CHARS : lowEnd() ? LOW_END_LOCAL_BUDGET_CHARS : LOCAL_BUDGET_CHARS)) pruneStore(store, 0.4);
    store.setItem(PREFIX + key, raw);
  } catch {
    pruneStore(store, 0.5); // quota: drop the older half, try once more
    try { store.setItem(PREFIX + key, raw); } catch { /* give up quietly */ }
  }
}

function cleanParams(params) {
  const out = {};
  for (const key of Object.keys(params).sort()) {
    const value = params[key];
    if (value == null || value === "") continue;
    out[key] = String(value);
  }
  return out;
}

const keyOf = (endpoint, params) => endpoint + "?" + new URLSearchParams(params).toString();

// How the app's own lookups were answered, reported (totals only) so the admin can see the cache hit rate.
const usage = { memory: 0, stored: 0, network: 0 };
let lastTier = "memory";
export function takeUsage() {
  const out = { ...usage };
  usage.memory = usage.stored = usage.network = 0;
  return out;
}

function readCache(key) {
  const hit = cache.get(key);
  if (hit) {
    if (Date.now() - hit.at <= hit.ttl) { lastTier = "memory"; return hit.data; }
    cache.delete(key);
  }
  // Not in memory (e.g. just after a reload): fall back to the stored copy.
  const saved = readStored(key);
  if (saved && Date.now() - saved.at <= saved.ttl) {
    cache.set(key, saved);
    lastTier = "stored";
    return saved.data;
  }
  return undefined;
}

// An expired copy that is still acceptable to show while a refresh runs.
function staleEntry(key, endpoint) {
  if (!STALE_OK.has(endpoint)) return null;
  const saved = readStored(key);
  return saved && Date.now() - saved.at <= STALE_MAX_MS ? saved : null;
}

const currentSeasonYear = () => { const d = new Date(); return d.getUTCMonth() >= 6 ? d.getUTCFullYear() : d.getUTCFullYear() - 1; };

// How long a response stays fresh. Mostly per endpoint, but a few answers are
// known to be final, which lets them live much longer.
export function ttlFor(endpoint, params, data) {
  if (endpoint === "fixtures") {
    const rows = Array.isArray(data) ? data : [];
    const statusOf = (fx) => fx?.fixture?.status?.short;
    const startedAt = (fx) => new Date(fx?.fixture?.date).getTime();
    rows.forEach((fx) => {
      if (SETTLED.has(statusOf(fx)) && Date.now() - startedAt(fx) > 3 * HOUR && fx.fixture?.id) finishedIds.add(fx.fixture.id);
    });
    if (rows.length && rows.every((fx) => finishedIds.has(fx?.fixture?.id))) return params.id ? DAY : 6 * HOUR; // all over: final
    if (params.team && (params.last || params.next)) return 15 * MIN; // a team's form only changes when a match ends
    if (params.date && rows.length && rows.every((fx) => statusOf(fx) === "NS")) return 10 * MIN; // nothing started: only kick-off times can move
    if (params.date && rows.length && !rows.some((fx) => ["1H", "HT", "2H", "ET", "BT", "P", "LIVE", "INT"].includes(statusOf(fx)))) return 2 * MIN; // nothing live right now
    return TTL_MS.fixtures;
  }
  // A finished season's table never changes again: keep it for a week instead of ten minutes.
  if (endpoint === "standings" && Number(params.season) && Number(params.season) < currentSeasonYear()) return 7 * DAY;
  if (["fixtures/events", "fixtures/lineups", "fixtures/statistics", "fixtures/players", "odds"].includes(endpoint) && Array.isArray(data) && data.length && finishedIds.has(Number(params.fixture))) return DAY;
  return TTL_MS[endpoint] ?? DEFAULT_TTL_MS;
}

function writeCache(key, endpoint, data, params = {}) {
  const entry = { at: Date.now(), ttl: ttlFor(endpoint, params, data), data };
  cache.set(key, entry);
  while (cache.size > (ultraLow() ? 40 : lowEnd() ? 80 : MAX_CACHE_ENTRIES)) cache.delete(cache.keys().next().value); // low-end phones keep fewer responses in memory
  writeStored(key, entry);
}

// Returns cached data synchronously if it is still fresh, else undefined.
export function peekFootball(endpoint, params = {}) {
  return readCache(keyOf(endpoint, cleanParams(params)));
}

// Pull-to-refresh forgets only what changes by the minute; slow data (players, venues, teams...) keeps its lifetime.
const LIVE_ENDPOINTS = new Set(["fixtures", "fixtures/events", "fixtures/lineups", "fixtures/statistics", "fixtures/players", "odds", "standings"]);
export function clearFootballCache({ all = false } = {}) {
  const drop = (name) => all || LIVE_ENDPOINTS.has(endpointOfKey(name.slice(PREFIX.length)));
  for (const key of [...cache.keys()]) if (drop(PREFIX + key)) cache.delete(key);
  for (const store of [safe(() => window.sessionStorage), safe(() => window.localStorage)]) {
    if (!store) continue;
    try { ownKeys(store).filter(drop).forEach((name) => store.removeItem(name)); } catch { /* ignore */ }
  }
}

function safe(fn) {
  try { return fn(); } catch { return null; }
}

// Transport
const FRIENDLY_ERRORS = {
  FOOTBALL_API_RATE_LIMIT: "The football data limit has been reached for now. Please try again later.",
  FOOTBALL_API_NETWORK_ERROR: "Couldn't load football data. Please try again.",
};

// A limit or breaker answer pauses all football requests until the wait is over.
let pausedUntil = 0;
// Only a real limit pauses (other failures keep their own message), and briefly: the server knows when it has requests again.
const pauseFrom = (res, data) => { if (res.status === 429) pausedUntil = Date.now() + Math.min(60, Math.max(15, Number(data?.retryAfter) || 60)) * 1000; };

async function requestOnce(endpoint, params) {
  if (Date.now() < pausedUntil) throw Object.assign(new Error(FRIENDLY_ERRORS.FOOTBALL_API_RATE_LIMIT), { status: 429, code: "FOOTBALL_API_RATE_LIMIT" });
  const query = new URLSearchParams({ endpoint, ...params });
  // Tell the shared cache a match ended long ago (details never change), so one visitor's request serves everyone.
  if (["fixtures/events", "fixtures/lineups", "fixtures/statistics", "fixtures/players"].includes(endpoint) && finishedIds.has(Number(params.fixture))) query.set("settled", "1");
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(BASE_URL + "?" + query.toString(), {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    const data = await res.json().catch(() => null);

    if (!res.ok) {
      pauseFrom(res, data);
      const error = new Error(
        FRIENDLY_ERRORS[data?.code] ||
          publicText(data?.error, "") ||
          "Football data couldn't be loaded. Please try again."
      );
      error.status = res.status;
      error.code = data?.code;
      throw error;
    }
    // Most endpoints return an array; teams/statistics returns a single object.
    if (data == null || typeof data !== "object") {
      throw new Error("Football data couldn't be loaded. Please try again.");
    }
    return data;
  } catch (error) {
    if (error?.name === "AbortError") throw new Error("Football data request timed out. Please try again.");
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}

async function request(endpoint, params) {
  try {
    return await requestOnce(endpoint, params);
  } catch (error) {
    // One quiet retry for transient network failures (not for API errors).
    if (error instanceof TypeError) {
      await new Promise((resolve) => setTimeout(resolve, 400));
      return requestOnce(endpoint, params);
    }
    throw error;
  }
}

// Matches from the other data sources (GOAL, KickoffAPI, Highlightly) have ids above this that API-Football doesn't know, so they are never sent
// to it: a match is remembered from the list it came in, and its details are not offered.
const GOAL_ID_BASE = 2_000_000_000;
const SEEN_KEY = "scoutwave.fb.otherMatches";
// id -> fixture. Kept for the tab, so reloading a match page from one of these sources still finds it.
const goalSeen = new Map((() => { try { return JSON.parse(window.sessionStorage.getItem(SEEN_KEY)) || []; } catch { return []; } })());
const isGoalValue = (v) => (String(v).match(/\d+/g) || []).some((n) => Number(n) >= GOAL_ID_BASE); // also "id-id" values such as head to head
function rememberGoal(rows) {
  if (!Array.isArray(rows)) return;
  let added = false;
  for (const row of rows) if (["goal", "kickoff", "highlightly"].includes(row?.source) && row.fixture?.id) { goalSeen.delete(row.fixture.id); goalSeen.set(row.fixture.id, row); added = true; }
  if (!added) return;
  while (goalSeen.size > 600) goalSeen.delete(goalSeen.keys().next().value);
  try { window.sessionStorage.setItem(SEEN_KEY, JSON.stringify([...goalSeen])); } catch { /* full or blocked: memory only */ }
}
async function goalFixtureById(id) {
  const known = goalSeen.get(Number(id));
  if (!known) return [];
  try { rememberGoal(await fetchFootballRaw("fixtures", { date: String(known.fixture.date).slice(0, 10) })); } catch { /* keep the old copy */ }
  return [goalSeen.get(Number(id)) || known];
}
async function fetchFootball(endpoint, params = {}) {
  const clean = cleanParams(params);
  // Highlightly matches (ids from 7 billion) do have lineups, events and statistics.
  const detail = ["fixtures/lineups", "fixtures/events", "fixtures/statistics", "odds"].includes(endpoint) && Number(clean.fixture) >= 7_000_000_000;
  const goal = ["fixtures/lineups", "fixtures/events"].includes(endpoint) ? goalSeen.get(Number(clean.fixture)) : null;
  // GOAL and KickoffAPI price a match by their own id.
  const priced = endpoint === "odds" ? goalSeen.get(Number(clean.fixture)) : null;
  const ownId = priced?.source === "goal" ? priced.fixture.goalId : priced?.source === "kickoff" ? priced.fixture.koId : null;
  if (ownId) return fetchFootballRaw(endpoint, { fixture: clean.fixture, ref: ownId });
  if (goal?.source === "goal" && goal.fixture.goalId) {
    const rows = await fetchFootballRaw(endpoint, { fixture: clean.fixture, ref: goal.fixture.goalId });
    return rows.map((row) => ({ ...row, team: goal.teams?.[row.side] || {} }));
  }
  if (!detail && Object.values(clean).some(isGoalValue)) return endpoint === "fixtures" && clean.id ? goalFixtureById(clean.id) : [];
  const data = await fetchFootballRaw(endpoint, params);
  if (endpoint === "fixtures") rememberGoal(data);
  return data;
}
async function fetchFootballRaw(endpoint, params = {}) {
  const clean = cleanParams(params);
  const key = keyOf(endpoint, clean);

  const cached = readCache(key);
  if (cached !== undefined) { usage[lastTier]++; return cached; }
  if (inflight.has(key)) { usage.memory++; return inflight.get(key); }

  const stale = staleEntry(key, endpoint);
  usage.network++;
  if (stale) usage.stored++;
  const promise = request(endpoint, clean)
    .then((raw) => {
      const data = endpoint === "fixtures" && Array.isArray(raw) ? raw.map(withFinalScore) : raw;
      writeCache(key, endpoint, data, clean);
      return data;
    })
    .finally(() => inflight.delete(key));

  inflight.set(key, promise);
  if (stale) {
    // Show the saved copy now; the refresh lands in the cache for next time.
    promise.catch(() => {});
    return stale.data;
  }
  return promise;
}

// API-Football's `search` fields accept letters, digits and spaces only.
export function cleanSearch(query) {
  return String(query || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Endpoints
export const footballRaw = fetchFootball; // for the lazily loaded extras (src/api/footballExtras.js)
export const searchLeagues = (query) => fetchFootball("leagues", { search: cleanSearch(query) });
export const searchTeams = (query) => fetchFootball("teams", { search: cleanSearch(query) });
export const searchPlayers = (query) => fetchFootball("players/profiles", { search: cleanSearch(query) });
export const searchVenues = (query) => fetchFootball("venues", { search: cleanSearch(query) });

export const getLeagueById = (id) => fetchFootball("leagues", { id });
export const getTeamById = (id) => fetchFootball("teams", { id });
export const getVenueById = (id) => fetchFootball("venues", { id });
export const getPlayerById = (id, season) => fetchFootball("players", { id, season });

// A player may have no record for the newest season yet (start of a season, or
// a calendar-year league in Jan-Jul), so fall back one season.
export async function getPlayerProfile(id) {
  const year = new Date().getFullYear();
  // Before July most players are still in last year's season: ask for that first.
  for (const season of new Date().getMonth() >= 6 ? [year, year - 1] : [year - 1, year]) {
    const rows = await getPlayerById(id, season);
    if (rows[0]) return rows[0];
  }
  return null;
}

export const getStandings = (leagueId, season, teamId = null) =>
  fetchFootball("standings", { league: leagueId, season, team: teamId });
export const getUpcomingFixtures = (leagueId, season, count = 8) =>
  fetchFootball("fixtures", { league: leagueId, season, next: count });
export const getTeamFixtures = (teamId, options = {}) => fetchFootball("fixtures", { team: teamId, ...options });
export const getTeamSquad = (teamId) => fetchFootball("players/squads", { team: teamId });
export const getTopScorers = (leagueId, season) => fetchFootball("players/topscorers", { league: leagueId, season });
export const getTopAssists = (leagueId, season) => fetchFootball("players/topassists", { league: leagueId, season });
export const getTopYellowCards = (leagueId, season) => fetchFootball("players/topyellowcards", { league: leagueId, season });
export const getTopRedCards = (leagueId, season) => fetchFootball("players/topredcards", { league: leagueId, season });
// Note: this endpoint answers with a single object, not an array.
// Every player of a club with his numbers for a season (page 1: the first 20 by the provider's order).
export const getTeamPlayers = (team, season) => fetchFootball("players", { team, season });
// The league table(s) a club appears in for one season (used for the position history).
export const getTeamStandings = (team, season) => fetchFootball("standings", { team, season });
export const getTeamStatistics = (team, league, season) => fetchFootball("teams/statistics", { team, league, season });
export const getHeadToHead = (home, away, last = 5) => fetchFootball("fixtures/headtohead", { h2h: home + "-" + away, last });
export const getTeamLeagues = (team) => fetchFootball("leagues", { team, current: "true" });
// Season selection for clubs: the seasons a club has data for, the competitions
// it played in a given season, and that season's full fixture list.
export const getTeamSeasons = (team) => fetchFootball("teams/seasons", { team });
export const getTeamLeaguesForSeason = (team, season) => fetchFootball("leagues", { team, season });
export const getTeamSeasonFixtures = (team, season) => fetchFootball("fixtures", { team, season });

// Richer entity pages ------------------------------------------------------
export const getCoach = (team) => fetchFootball("coachs", { team });
// Seasons for which the provider has this player (array of years).
export const getPlayerSeasons = (player) => fetchFootball("players/seasons", { player });
export const getPlayerTrophies = (player) => fetchFootball("trophies", { player });
export const getPlayerTransfers = (player) => fetchFootball("transfers", { player });
export const getVenueTeams = (venue) => fetchFootball("teams", { venue });
export const getVenueFixtures = (venue, options = {}) => fetchFootball("fixtures", { venue, ...options });
export const getLeagueTeams = (league, season) => fetchFootball("teams", { league, season });
export const getLeagueFixtures = (league, season, options = {}) =>
  fetchFootball("fixtures", { league, season, ...options });

// Only the by-date list needs the timezone ("date" = the user's local day); leaving it out elsewhere shares one cached answer worldwide.
// UTC days: one URL, one cached answer worldwide; keep the matches on the user's local day.
function localDay(date) {
  const [y, m, d] = String(date).split("-").map(Number), from = new Date(y, m - 1, d).getTime(), to = new Date(y, m - 1, d + 1).getTime();
  return from < to ? { from, to, days: [...new Set([from, to - 1].map((t) => new Date(t).toISOString().slice(0, 10)))] } : null;
}
const inDay = (lists, { from, to }) => lists.flat().filter((fx) => { const t = (fx?.fixture?.timestamp || 0) * 1000 || Date.parse(fx?.fixture?.date); return t >= from && t < to; }).sort((a, b) => a.fixture.timestamp - b.fixture.timestamp);
export async function getFixturesByDate(date) {
  const day = localDay(date);
  return day ? inDay(await Promise.all(day.days.map((utc) => fetchFootball("fixtures", { date: utc }))), day) : fetchFootball("fixtures", { date, timezone: userTimezone() });
}
export function peekFixturesByDate(date) {
  const day = localDay(date), lists = day ? day.days.map((utc) => peekFootball("fixtures", { date: utc })) : [peekFootball("fixtures", { date, timezone: userTimezone() })];
  return lists.every(Array.isArray) ? (day ? inDay(lists, day) : lists[0]) : null;
}
export const getFixtureById = (id) => fetchFootball("fixtures", { id });
export const getFixtureEvents = (fixture) => fetchFootball("fixtures/events", { fixture });
export const getFixtureLineups = (fixture) => fetchFootball("fixtures/lineups", { fixture });
export const getFixtureStatistics = (fixture) => fetchFootball("fixtures/statistics", { fixture });
// Per-player match stats; each entry carries games.rating (a string like "7.3", or null).
export const getFixturePlayers = (fixture) => fetchFootball("fixtures/players", { fixture });
export const getFixtureOdds = (fixture) => fetchFootball("odds", { fixture });

// Rounds of a competition, oldest first ("Regular Season - 12", "Round of 16"...).
export const getLeagueRounds = (league, season) => fetchFootball("fixtures/rounds", { league, season });
export const getCurrentRound = (league, season) => fetchFootball("fixtures/rounds", { league, season, current: "true" });

// The API accepts up to 20 ids per call, dash-separated.
export async function getFixturesByIds(ids) {
  const all = [...new Set(ids)];
  // Matches from the other sources are looked up one by one: mixed into a batch, they would blank the whole batch.
  const unique = all.filter((id) => !isGoalValue(id));
  const others = all.filter(isGoalValue).map((id) => fetchFootball("fixtures", { id }));
  const chunks = [];
  for (let i = 0; i < unique.length; i += 20) chunks.push(unique.slice(i, i + 20));
  const results = await Promise.all([
    ...chunks.map((chunk) => fetchFootball("fixtures", { ids: chunk.join("-") })),
    ...others,
  ]);
  return results.flat();
}

// Flattens API-Football's odds payload into one row per bookmaker for the
// "Match Winner" market: [{ book, h, d, a }].
export function oddsRows(payload) {
  const rows = [];
  const bookmakers = Array.isArray(payload) ? payload[0]?.bookmakers || [] : [];
  for (const bookmaker of bookmakers) {
    const bet = (bookmaker.bets || []).find((b) => b.id === 1 || /match winner/i.test(b.name || ""));
    if (!bet) continue;
    const pick = (label) => Number((bet.values || []).find((v) => v.value === label)?.odd);
    const row = { book: bookmaker.name, h: pick("Home"), d: pick("Draw"), a: pick("Away") };
    if ([row.h, row.d, row.a].some(Number.isFinite)) rows.push(row);
  }
  return rows;
}
