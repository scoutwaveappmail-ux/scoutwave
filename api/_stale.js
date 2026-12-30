// The last good API-Football answer for slow-changing data, kept in api_cache (migration 009) and served when
// API-Football can't answer. The other sources use different ids, so they can't stand in for these pages.
// Best effort: without the table or the service key it does nothing.
import { env, sb } from "./_admin.js";
import { q } from "./_query.js";

const DAY = 86400_000;
// endpoint -> oldest copy still worth showing. Live data (fixtures, events, odds, injuries...) is deliberately absent.
const MAX_AGE = {
  leagues: 30 * DAY, teams: 30 * DAY, venues: 365 * DAY, "players/profiles": 30 * DAY, players: 7 * DAY,
  "players/squads": 30 * DAY, "players/seasons": 30 * DAY, "teams/seasons": 30 * DAY, coachs: 30 * DAY,
  trophies: 30 * DAY, transfers: 30 * DAY, "teams/statistics": 3 * DAY, standings: 3 * DAY,
  "players/topscorers": 3 * DAY, "players/topassists": 3 * DAY, "players/topyellowcards": 3 * DAY,
  "players/topredcards": 3 * DAY, "fixtures/headtohead": 7 * DAY, "fixtures/rounds": 7 * DAY,
};
// Searches that can also be answered from any saved row whose name matches.
const NAME = { teams: (r) => r?.team?.name, leagues: (r) => r?.league?.name, venues: (r) => r?.name, "players/profiles": (r) => r?.player?.name };
const ID = { teams: (r) => r?.team?.id, leagues: (r) => r?.league?.id, venues: (r) => r?.id, "players/profiles": (r) => r?.player?.id };

const usable = (endpoint) => Object.hasOwn(MAX_AGE, endpoint) && !!env("SUPABASE_SERVICE_ROLE_KEY");
const keyOf = (endpoint, params) => { const p = new URLSearchParams(params); p.sort(); return "fb:" + endpoint + "?" + p; };
const plain = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
// Never let the database hold up a visitor.
const quickly = (promise) => Promise.race([promise.catch(() => null), new Promise((done) => setTimeout(done, 1500, null))]);

export async function saveAnswer(endpoint, params, body) {
  if (!usable(endpoint) || !body || (Array.isArray(body) && !body.length)) return;
  // The full league list is far over the size limit with every season's details, so only what the app reads is kept.
  const full = endpoint === "leagues" && String(new URLSearchParams(params)) === "current=true" && Array.isArray(body);
  if (full) body = body.map((r) => ({ league: r.league, country: r.country }));
  if (JSON.stringify(body).length > (full ? 600_000 : 300_000)) return;
  await quickly(sb("/rest/v1/api_cache?on_conflict=key", {
    method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: [{ key: keyOf(endpoint, params), data: body, fetched_at: new Date().toISOString() }],
  }));
}

// -> the saved body, or null.
export async function savedAnswer(endpoint, params) {
  if (!usable(endpoint)) return null;
  const since = Date.now() - MAX_AGE[endpoint], key = keyOf(endpoint, params);
  if (key.length > 700) return null;

  const exact = await quickly(sb(`/rest/v1/api_cache?key=eq.${q.text(key)}&fetched_at=gte.${q.iso(since)}&select=data&limit=1`));
  if (exact?.[0]) return exact[0].data;

  const term = plain(params.get("search")).trim();
  if (!term || !NAME[endpoint] || [...params.keys()].length !== 1) return null;
  // The star is ours (PostgREST's wildcard); the prefix is encoded, and the endpoint is one of MAX_AGE's keys.
  const rows = await quickly(sb(`/rest/v1/api_cache?key=like.${q.text("fb:" + endpoint + "?")}*&fetched_at=gte.${q.iso(since)}&select=data&order=fetched_at.desc&limit=${q.int(150)}`));
  const found = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    for (const item of Array.isArray(row.data) ? row.data : []) {
      if (plain(NAME[endpoint](item)).includes(term)) found.set(ID[endpoint](item), item);
    }
  }
  return found.size ? [...found.values()].slice(0, 30) : null; // nothing saved is an outage, not "no results"
}
