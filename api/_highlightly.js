// Highlightly (highlightly.net) football API: a fourth source for the day and live lists, and match video clips.
//
//   HIGHLIGHTLY_API_KEY        from highlightly.net/dashboard (or RapidAPI). Without it nothing here runs.
//   HIGHLIGHTLY_API_BASE       default https://soccer.highlightly.net. RapidAPI users:
//                              https://football-highlights-api.p.rapidapi.com
//   HIGHLIGHTLY_LIVE_TTL       seconds the live list is cached (default 300: the free plan is 100 requests a day)
//   HIGHLIGHTLY_DAY_TTL        seconds a day list is cached (default 1800)
//   HIGHLIGHTLY_MAX_PAGES      pages of 100 matches read per list (default 3)
//   HIGHLIGHTLY_CLIPS_PER_DAY  highlight searches per server instance per day (default 30)
// Switched on/off and chosen as primary in the admin dashboard (/mingt-t -> Remote config).
import { awaitingResult } from "./_overdue.js";
import { noteQuota, takeQuota } from "./_quota.js";
import { env } from "./_admin.js";
import { recordUsage } from "./_usage.js";
import { recordServiceError } from "./_errors.js";
import { toOddsBody } from "./_odds.js";

// Its own id range, above the other sources, so a match is never mistaken for another provider's.
export const HIGHLIGHTLY_ID_BASE = 7_000_000_000;
const numericId = (v) => (v !== null && v !== "" && Number.isSafeInteger(Number(v)) ? HIGHLIGHTLY_ID_BASE + Number(v) : null);

export const highlightlyConfigured = () => env("HIGHLIGHTLY_API_KEY") !== "";

// state.description -> [API-Football short code, long text]
const STATUS = {
  "not started": ["NS", "Not Started"], "first half": ["1H", "First Half"], "half time": ["HT", "Halftime"], "second half": ["2H", "Second Half"],
  "extra time": ["ET", "Extra Time"], "break time": ["BT", "Break Time"], penalties: ["P", "Penalty In Progress"], suspended: ["SUSP", "Match Suspended"],
  interrupted: ["INT", "Match Interrupted"], finished: ["FT", "Match Finished"], "finished after penalties": ["PEN", "Match Finished After Penalty"],
  "finished after extra time": ["AET", "Match Finished After Extra Time"], postponed: ["PST", "Match Postponed"], cancelled: ["CANC", "Match Cancelled"],
  abandoned: ["ABD", "Match Abandoned"], awarded: ["AWD", "Technical Loss"], "in progress": ["LIVE", "In Progress"],
  "to be announced": ["TBD", "Time To Be Defined"],
};
const IN_PLAY = new Set(["1H", "HT", "2H", "ET", "BT", "P", "INT", "SUSP", "LIVE"]);

// "3 - 1" -> [3, 1]
const pair = (s) => { const m = /^\s*(\d+)\s*-\s*(\d+)\s*$/.exec(String(s ?? "")); return m ? [Number(m[1]), Number(m[2])] : [null, null]; };

export function mapHighlightlyFixture(row) {
  const ms = Date.parse(row?.date);
  const id = numericId(row?.id);
  if (id === null || !Number.isFinite(ms) || !row?.homeTeam?.name || !row?.awayTeam?.name) return null;
  const [short, long] = STATUS[String(row.state?.description || "").toLowerCase()] || ["TBD", "Status unknown"];
  const started = !["NS", "PST", "CANC", "TBD"].includes(short);
  const done = ["FT", "AET", "PEN"].includes(short);
  const [gh, ga] = started ? pair(row.state?.score?.current) : [null, null];
  const [ph, pa] = pair(row.state?.score?.penalties);
  const [wh, wa] = short === "PEN" && ph !== null ? [ph, pa] : [gh, ga];
  const decided = done && wh !== null && wa !== null && wh !== wa;
  const team = (t) => ({ id: numericId(t.id), name: String(t.name), logo: String(t.logo || "") });
  const l = row.league || {};
  const clock = Number(row.state?.clock);
  return {
    fixture: { id, referee: null, timezone: "UTC", date: new Date(ms).toISOString(), timestamp: Math.floor(ms / 1000), periods: { first: null, second: null }, venue: { id: null, name: null, city: null }, status: { long, short, elapsed: Number.isFinite(clock) && row.state?.clock != null ? clock : null, extra: null } },
    league: { id: numericId(l.id), name: String(l.name || ""), country: String(row.country?.name || ""), logo: String(l.logo || ""), flag: null, season: Number(l.season) || new Date(ms).getUTCFullYear(), round: String(row.round || "") },
    teams: { home: { ...team(row.homeTeam), winner: decided ? wh > wa : null }, away: { ...team(row.awayTeam), winner: decided ? wa > wh : null } },
    goals: { home: gh, away: ga },
    score: { halftime: { home: null, away: null }, fulltime: { home: done ? gh : null, away: done ? ga : null }, extratime: { home: null, away: null }, penalty: { home: ph, away: pa } },
    source: "highlightly",
  };
}

let pausedUntil = 0; // this instance stops asking after a limit or a rejected key
let oddsPausedUntil = 0; // odds are a paid feature: a refusal stops odds requests only
export const resetHighlightly = () => { pausedUntil = 0; oddsPausedUntil = 0; detailCache.clear(); clipCache.clear(); dayCache.clear(); clipDay = ""; clipCount = 0; };
const pause = (ms) => { pausedUntil = Math.max(pausedUntil, Date.now() + ms); };

// One request -> the parsed body, or null. Never throws.
async function ask(path, query, label, valid = (b) => Array.isArray(b?.data)) {
  if (!highlightlyConfigured() || Date.now() < pausedUntil) return null;
  const fail = async (kind, text, status) => {
    await recordUsage("highlightly", label, 1, 1);
    await recordServiceError("highlightly", kind, label, text, status);
    return null;
  };
  if (!(await takeQuota("highlightly", 2))) return null;
  let res, body, url;
  try {
    url = new URL((env("HIGHLIGHTLY_API_BASE") || "https://soccer.highlightly.net").replace(/\/+$/, "") + path);
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
    const headers = { "x-rapidapi-key": env("HIGHLIGHTLY_API_KEY"), Accept: "application/json" };
    if (url.hostname.endsWith(".rapidapi.com")) headers["x-rapidapi-host"] = url.hostname;
    res = await fetch(url, { headers, signal: AbortSignal.timeout(5000) });
    body = await res.json().catch(() => null);
  } catch (error) {
    return fail("network", String(error?.message || error), null);
  }
  const left = res.headers?.get?.("x-ratelimit-requests-remaining");
  await noteQuota("highlightly", left, res.headers?.get?.("x-ratelimit-requests-limit"));
  if (left != null && left !== "" && Number(left) <= 2) pause(60 * 60 * 1000); // reset time isn't given: look again in an hour
  if (!res.ok || !valid(body)) {
    const s = res.status;
    if (s === 429) pause(60 * 60 * 1000);
    if (label === "odds" && (s === 401 || s === 402 || s === 403)) oddsPausedUntil = Date.now() + 6 * 3600_000;
    else if (s === 401 || s === 403) pause(30 * 60 * 1000);
    const kind = s === 401 || s === 403 ? "key" : s === 429 ? "quota" : "other";
    return fail(kind, String(body?.message || body?.error || "HTTP " + s), s);
  }
  await recordUsage("highlightly", label, 1, 0);
  return body;
}

// All pages of one day, up to the cap. -> rows, or null if the first page failed.
// Remembered briefly, so asking twice (the backup path can) doesn't spend the small daily allowance twice.
const dayCache = new Map();
async function dayRows(date, timezone, label) {
  const ttl = 1000 * Math.max(60, Number(env(label === "fixtures/live" ? "HIGHLIGHTLY_LIVE_TTL" : "HIGHLIGHTLY_DAY_TTL")) || (label === "fixtures/live" ? 300 : 1800));
  const key = date + "|" + (timezone || "");
  const hit = dayCache.get(key);
  // A list still waiting for results is not kept as long.
  if (hit && Date.now() - hit.at < (awaitingResult(hit.rows.map(mapHighlightlyFixture).filter(Boolean)) ? Math.min(ttl, 300_000) : ttl)) return hit.rows;
  const pages = Math.max(1, Number(env("HIGHLIGHTLY_MAX_PAGES")) || 3);
  const rows = [];
  for (let page = 0; page < pages; page++) {
    const body = await ask("/matches", { date, ...(timezone ? { timezone } : {}), limit: "100", offset: String(page * 100) }, label);
    if (!body) return page ? rows : null;
    rows.push(...body.data);
    if (rows.length >= Number(body.pagination?.totalCount || 0) || !body.data.length) break;
  }
  dayCache.set(key, { at: Date.now(), rows });
  if (dayCache.size > 20) dayCache.delete(dayCache.keys().next().value);
  return rows;
}

// Same contract as goalServes: { status, cache, body, source } or null when Highlightly can't help. Never throws.
export async function highlightlyServes(endpoint, params, { allowEmpty = true } = {}) {
  if (endpoint !== "fixtures" || !highlightlyConfigured()) return null;
  const keys = [...params.keys()].filter((k) => k !== "timezone" && k !== "settled");
  if (keys.length !== 1) return null;
  const seconds = (name, fallback) => Math.max(60, Number(env(name)) || fallback);
  const live = keys[0] === "live" && params.get("live") === "all";
  const date = keys[0] === "date" && /^\d{4}-\d{2}-\d{2}$/.test(params.get("date")) ? params.get("date") : null;
  if (!live && !date) return null;

  let rows;
  if (date) rows = await dayRows(date, params.get("timezone"), "fixtures/date");
  else {
    // There is no live filter: read today (and yesterday just after midnight UTC) and keep what is in play.
    const now = Date.now();
    const days = [...new Set([new Date(now - 3 * 3600_000), new Date(now)].map((d) => d.toISOString().slice(0, 10)))];
    for (const day of days) {
      const found = await dayRows(day, null, "fixtures/live");
      if (found) rows = [...(rows || []), ...found];
    }
  }
  if (!rows) return null;
  let mapped = rows.map(mapHighlightlyFixture).filter(Boolean);
  if (live) mapped = mapped.filter((fx) => IN_PLAY.has(fx.fixture.status.short));
  mapped.sort((a, b) => a.fixture.timestamp - b.fixture.timestamp);
  if (!mapped.length && !allowEmpty) return null;
  const day = seconds("HIGHLIGHTLY_DAY_TTL", 1800);
  const ttl = live ? seconds("HIGHLIGHTLY_LIVE_TTL", 300) : awaitingResult(mapped) ? Math.min(day, 300) : day;
  return { status: 200, cache: "public, s-maxage=" + ttl + ", stale-while-revalidate=" + ttl * 4, body: mapped, source: "highlightly" };
}

// --- one match: lineups, events, statistics --------------------------------
const POS = { Goalkeeper: "G", Defender: "D", Midfielder: "M", Forward: "F" };
const hTeam = (t) => ({ id: numericId(t?.id), name: String(t?.name || ""), logo: String(t?.logo || "") });
const person = (id, name) => ({ id: Number(id) > 0 ? numericId(id) : null, name: name ? String(name) : null });

function lineupSide(t) {
  const player = (p, grid) => ({ player: { ...person(p?.id, p?.name), number: p?.number ?? null, pos: POS[p?.position] || "", grid } });
  // The first row is the goalkeeper, then one row for each line of the formation.
  const startXI = (t?.initialLineup || []).flatMap((row, r) => (row || []).map((p, c) => player(p, r + 1 + ":" + (c + 1))));
  if (!startXI.length) return null;
  return { team: hTeam(t), formation: String(t.formation || ""), startXI, substitutes: (t.substitutes || []).map((p) => player(p, null)), coach: null };
}

function eventRow(e) {
  const clock = /^\s*(\d+)(?:\s*\+\s*(\d+))?/.exec(String(e?.time ?? ""));
  const kind = String(e?.type || "");
  const [type, detail] =
    kind === "Substitution" ? ["subst", "Substitution"] :
    kind === "Yellow Card" || kind === "Red Card" ? ["Card", kind] :
    kind.startsWith("VAR") ? ["Var", kind.replace(/^VAR /, "")] :
    ["Goal", kind === "Goal" ? "Normal Goal" : kind];
  const other = type === "subst" ? person(e?.assistingPlayerId, e?.substituted || e?.assist) : person(e?.assistingPlayerId, e?.assist);
  return { time: { elapsed: clock ? Number(clock[1]) : null, extra: clock?.[2] ? Number(clock[2]) : null }, team: hTeam(e?.team), player: person(e?.playerId, e?.player), assist: other, type, detail, comments: null };
}

function statsRow(row) {
  return {
    team: hTeam(row?.team),
    statistics: (row?.statistics || []).map((s) => {
      const type = String(s.displayName || "");
      const share = /possession|accuracy|percentage/i.test(type) && s.value >= 0 && s.value <= 1;
      return { type, value: share ? Math.round(s.value * 100) + "%" : s.value };
    }),
  };
}

const fullTime = (b) => toOddsBody((b.data?.[0]?.odds || [])
  .filter((m) => m?.market === "Full Time Result")
  .map((m) => { const of = (name) => m.values?.find((v) => v.value === name)?.odd; return { book: m.bookmakerName || "Bookmaker " + m.bookmakerId, h: of("Home"), d: of("Draw"), a: of("Away") }; }));

// The free plan is 100 requests a day, so answers are kept a while.
const DETAIL = {
  odds: { path: "/odds", query: (id) => ({ matchId: String(id), oddsType: "prematch" }), ttl: 3600, valid: (b) => Array.isArray(b?.data), map: fullTime },
  "fixtures/lineups": { path: "/lineups/", ttl: 900, valid: (b) => !!b?.homeTeam && !!b?.awayTeam, map: (b) => [lineupSide(b.homeTeam), lineupSide(b.awayTeam)].filter(Boolean) },
  "fixtures/events": { path: "/events/", ttl: 120, valid: Array.isArray, map: (b) => b.map(eventRow) },
  "fixtures/statistics": { path: "/statistics/", ttl: 300, valid: Array.isArray, map: (b) => b.map(statsRow) },
};
const detailCache = new Map();

export const isHighlightlyDetail = (endpoint, fixture) => Object.hasOwn(DETAIL, endpoint) && Number(fixture) >= HIGHLIGHTLY_ID_BASE;

// -> { status, cache, body, source } or null.
export async function highlightlyDetail(endpoint, fixture) {
  if (!isHighlightlyDetail(endpoint, fixture) || !highlightlyConfigured()) return null;
  const d = DETAIL[endpoint];
  if (endpoint === "odds" && Date.now() < oddsPausedUntil) return null;
  const key = endpoint + "|" + fixture;
  let hit = detailCache.get(key);
  if (!hit || Date.now() >= hit.until) {
    const id = Number(fixture) - HIGHLIGHTLY_ID_BASE;
    const raw = await ask(d.query ? d.path : d.path + id, d.query ? d.query(id) : {}, endpoint, d.valid);
    if (!raw) return null;
    const body = d.map(raw);
    hit = { body, until: Date.now() + (body.length ? d.ttl : 300) * 1000 };
    detailCache.set(key, hit);
    if (detailCache.size > 200) detailCache.delete(detailCache.keys().next().value);
  }
  const ttl = hit.body.length ? d.ttl : 300;
  return { status: 200, cache: "public, s-maxage=" + ttl + ", stale-while-revalidate=" + ttl, body: hit.body, source: "highlightly" };
}

// --- video highlights ------------------------------------------------------
const clipCache = new Map();
let clipDay = "", clipCount = 0;
const plain = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\b(fc|afc|cf|sc)\b/g, "").replace(/[^a-z0-9]/g, "");
const sameTeam = (a, b) => { const x = plain(a), y = plain(b); return !!x && !!y && (x.includes(y) || y.includes(x)); };
const httpsOnly = (u) => (/^https:\/\//i.test(String(u || "")) ? String(u) : "");

// -> [{ title, url, image, source, verified }], or null when the search couldn't be made.
export async function highlightlyClips(date, home, away) {
  const key = [date, plain(home), plain(away)].join("|");
  const hit = clipCache.get(key);
  if (hit && hit.until > Date.now()) return hit.clips;
  const today = new Date().toISOString().slice(0, 10);
  if (today !== clipDay) { clipDay = today; clipCount = 0; }
  if (clipCount >= (Number(env("HIGHLIGHTLY_CLIPS_PER_DAY")) || 30)) return null;
  clipCount++;
  const body = await ask("/highlights", { date, homeTeamName: home, limit: "40" }, "highlights");
  if (!body) return null;
  const clips = body.data
    .filter((c) => sameTeam(c.match?.awayTeam?.name, away) && httpsOnly(c.url))
    .map((c) => ({ title: String(c.title || "Highlight").slice(0, 160), url: httpsOnly(c.url), image: httpsOnly(c.imgUrl), source: String(c.source || "").slice(0, 40), verified: c.type === "VERIFIED" }))
    .sort((a, b) => Number(b.verified) - Number(a.verified))
    .slice(0, 6);
  clipCache.set(key, { clips, until: Date.now() + (clips.length ? 6 * 3600_000 : 3600_000) });
  if (clipCache.size > 300) clipCache.delete(clipCache.keys().next().value);
  return clips;
}
