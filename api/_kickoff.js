// KickoffAPI (kickoffapi.com, v2) as a third source of football data. Like GOAL (_goalapi.js) it only answers the lists
// both providers share cleanly: fixtures for a day, and live matches, returned in API-Football's shape.
//
//   KICKOFF_API_KEY       the key from app.kickoffapi.com/portal. Without it nothing here runs.
//   KICKOFF_API_BASE      override for testing; default https://api.kickoffapi.com/api/v2
//   KICKOFF_LIVE_TTL      seconds the live list is cached (default 60)
//   KICKOFF_DAY_TTL       seconds a day list is cached (default 300)
//   KICKOFF_API_TIMEOUT_MS  default 5000
// Switched on/off and chosen as primary in the admin dashboard (/mingt-t -> Remote config).
import { awaitingResult } from "./_overdue.js";
import { noteQuota, takeQuota } from "./_quota.js";
import { env } from "./_admin.js";
import { recordUsage } from "./_usage.js";
import { recordServiceError } from "./_errors.js";
import { toOddsBody } from "./_odds.js";

// KickoffAPI ids are strings ("fx_..."). They become numbers in their own range, above API-Football and GOAL, so a match
// is never mistaken for another provider's (and stored predictions never attach to the wrong one).
export const KICKOFF_ID_BASE = 5_000_000_000;
export function kickoffNumericId(id) {
  const s = String(id ?? "");
  if (!s) return null;
  let h = 2166136261; // FNV-1a
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return KICKOFF_ID_BASE + (h % 900_000_000);
}

export const kickoffConfigured = () => env("KICKOFF_API_KEY") !== "";

const STATUS = {
  NS: "Not Started", "1H": "First Half", HT: "Halftime", "2H": "Second Half", ET: "Extra Time", P: "Penalty In Progress",
  LIVE: "In Progress", FT: "Match Finished", AET: "Match Finished After Extra Time", PEN: "Match Finished After Penalty",
  PST: "Match Postponed", CANC: "Match Cancelled", SUSP: "Match Suspended", ABD: "Match Abandoned",
};
const num = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

export function mapKickoffFixture(row) {
  const ms = Date.parse(row?.date);
  const id = kickoffNumericId(row?.id);
  if (id === null || !Number.isFinite(ms) || !row?.home?.name || !row?.away?.name) return null;
  const given = String(row.status?.short || "NS").toUpperCase().replace(/[\s-]+/g, "_");
  const short = { FINISHED: "FT", FULL_TIME: "FT", FULLTIME: "FT", ENDED: "FT", COMPLETED: "FT", POSTPONED: "PST", CANCELLED: "CANC" }[given] || given;
  const started = !["NS", "PST", "CANC", "TBD"].includes(short);
  const done = ["FT", "AET", "PEN"].includes(short);
  const gh = num(row.score?.home), ga = num(row.score?.away);
  const decided = started && gh !== null && ga !== null && gh !== ga;
  const team = (t) => ({ id: kickoffNumericId(t.id), name: String(t.name), logo: String(t.logo || "") });
  const l = row.league || {};
  return {
    fixture: { id, koId: String(row.id), referee: null, timezone: "UTC", date: new Date(ms).toISOString(), timestamp: Math.floor(ms / 1000), periods: { first: null, second: null }, venue: { id: null, name: null, city: null }, status: { long: STATUS[short] || short, short, elapsed: num(row.status?.elapsed), extra: null } },
    league: { id: kickoffNumericId(l.id), name: String(l.name || ""), country: String(l.country || ""), logo: String(l.logo || ""), flag: null, season: num(l.season) ?? new Date(ms).getUTCFullYear(), round: "" },
    teams: { home: { ...team(row.home), winner: decided ? gh > ga : null }, away: { ...team(row.away), winner: decided ? ga > gh : null } },
    goals: { home: started ? gh : null, away: started ? ga : null },
    score: { halftime: { home: num(row.score?.halftime?.home), away: num(row.score?.halftime?.away) }, fulltime: { home: done ? gh : null, away: done ? ga : null }, extratime: { home: null, away: null }, penalty: { home: null, away: null } },
    source: "kickoff",
  };
}

let pausedUntil = 0; // this instance stops asking after a limit or a rejected key
export const resetKickoff = () => { pausedUntil = 0; };
const pause = (until) => { pausedUntil = Math.max(pausedUntil, until); };

function plan(endpoint, params) {
  if (endpoint !== "fixtures") return null;
  const keys = [...params.keys()].filter((k) => k !== "timezone" && k !== "settled");
  if (keys.length !== 1) return null;
  const seconds = (name, fallback) => Math.max(15, Number(env(name)) || fallback);
  if (keys[0] === "date" && /^\d{4}-\d{2}-\d{2}$/.test(params.get("date"))) return { query: { date: params.get("date") }, label: "fixtures/date", ttl: seconds("KICKOFF_DAY_TTL", 300) };
  if (keys[0] === "live" && params.get("live") === "all") return { query: { live: "all" }, label: "fixtures/live", ttl: seconds("KICKOFF_LIVE_TTL", 60) };
  return null;
}

// Same contract as goalServes: { status, cache, body, source } or null when KickoffAPI can't help. Never throws.
export async function kickoffServes(endpoint, params, { allowEmpty = true } = {}) {
  if (!kickoffConfigured() || Date.now() < pausedUntil) return null;
  const p = plan(endpoint, params);
  if (!p) return null;
  const fail = async (kind, text, status) => {
    await recordUsage("kickoff", p.label, 1, 1);
    await recordServiceError("kickoff", kind, p.label, text, status);
    return null;
  };
  const base = (env("KICKOFF_API_BASE") || "https://api.kickoffapi.com/api/v2").replace(/\/+$/, "");
  const url = new URL(base + "/fixtures");
  for (const [k, v] of Object.entries({ ...p.query, limit: "2000" })) url.searchParams.set(k, v);
  if (!(await takeQuota("kickoff", 2))) return null;
  let res, body;
  try {
    res = await fetch(url, { headers: { "x-api-key": env("KICKOFF_API_KEY"), Accept: "application/json" }, signal: AbortSignal.timeout(Math.max(100, Number(env("KICKOFF_API_TIMEOUT_MS")) || 5000)) });
    body = await res.json().catch(() => null);
  } catch (error) {
    return fail("network", String(error?.message || error), null);
  }
  const header = (n) => { const v = res.headers?.get?.(n); return v == null || v === "" ? null : Number(v); };
  // Stop before a limit is reached (both reset headers are Unix seconds).
  const dayLeft = header("x-ratelimit-daily-remaining"), minuteLeft = header("x-ratelimit-remaining");
  await noteQuota("kickoff", dayLeft, header("x-ratelimit-daily-limit"));
  if (dayLeft !== null && dayLeft <= 2) pause((header("x-ratelimit-daily-reset") || 0) * 1000);
  if (minuteLeft !== null && minuteLeft <= 1) pause((header("x-ratelimit-reset") || 0) * 1000);
  if (!res.ok || !Array.isArray(body?.data)) {
    const s = res.status;
    if (s === 429) pause(Date.now() + Math.max(30, header("retry-after") || 60) * 1000);
    if (s === 401 || s === 403) pause(Date.now() + 30 * 60 * 1000);
    const kind = s === 401 || s === 403 ? "key" : s === 429 ? "rate" : s >= 500 ? "other" : "other";
    return fail(kind, String(body?.error || body?.code || "HTTP " + s), s);
  }
  await recordUsage("kickoff", p.label, 1, 0);
  const mapped = body.data.map(mapKickoffFixture).filter(Boolean).sort((a, b) => a.fixture.timestamp - b.fixture.timestamp);
  if (!mapped.length && (!allowEmpty || body.data.length)) return null;
  const ttl = awaitingResult(mapped) ? Math.min(p.ttl, 120) : p.ttl;
  return { status: 200, cache: "public, s-maxage=" + ttl + ", stale-while-revalidate=" + ttl, body: mapped, source: "kickoff" };
}

// Pre-match prices for one match, asked for by KickoffAPI's own id ("fx_..."). A paid-plan feature.
let oddsPausedUntil = 0;
export const isKickoffOdds = (endpoint, ref) => endpoint === "odds" && /^fx_[A-Za-z0-9]{1,60}$/.test(ref);

export async function kickoffOdds(ref) {
  if (!kickoffConfigured() || Date.now() < Math.max(pausedUntil, oddsPausedUntil)) return null;
  const fail = async (kind, text, status) => {
    await recordUsage("kickoff", "odds", 1, 1);
    await recordServiceError("kickoff", kind, "odds", text, status);
    return null;
  };
  const base = (env("KICKOFF_API_BASE") || "https://api.kickoffapi.com/api/v2").replace(/\/+$/, "");
  if (!(await takeQuota("kickoff", 2))) return null;
  let res, body;
  try {
    res = await fetch(new URL(base + "/odds?fixture=" + ref + "&limit=2000"), { headers: { "x-api-key": env("KICKOFF_API_KEY"), Accept: "application/json" }, signal: AbortSignal.timeout(5000) });
    body = await res.json().catch(() => null);
  } catch (error) {
    return fail("network", String(error?.message || error), null);
  }
  if (!res.ok || !Array.isArray(body?.data)) {
    const s = res.status;
    if (s === 401 || s === 402 || s === 403) oddsPausedUntil = Date.now() + 6 * 3600 * 1000;
    if (s === 429) pause(Date.now() + 60 * 1000);
    return fail(s === 429 ? "rate" : "other", String(body?.error || body?.code || "HTTP " + s), s);
  }
  await recordUsage("kickoff", "odds", 1, 0);
  // Rows from KickoffAPI's own model (bookmaker id 0) are estimates, not bookmaker prices: left out.
  const rows = body.data.filter((r) => r?.bookmaker?.id !== 0 && r?.kind !== "model" && /^match winner$/i.test(r?.betType?.name || ""))
    .map((r) => { const of = (name) => r.values?.find((v) => v.value === name)?.odd; return { book: r.bookmaker?.name, h: of("Home"), d: of("Draw"), a: of("Away") }; });
  return { status: 200, cache: "public, s-maxage=600, stale-while-revalidate=600", body: toOddsBody(rows), source: "kickoff" };
}
