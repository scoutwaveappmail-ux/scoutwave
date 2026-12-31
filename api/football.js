// Serverless proxy for API-Football. The key stays on the server.
// Set SCOUTWAVE_FOOTBALL_API_KEY in the Vercel project environment variables.

import { recordUsage } from "./_usage.js";
import { classifyError, recordServiceError } from "./_errors.js";
import { breakerOpen, tripBreaker, usageGate, quotaReturned } from "./_breaker.js";
import { footballStatus } from "./_predict.js";
import { providerSettings, providerOrder, SECONDARY } from "./_providers.js";
import { isGoalDetail, goalDetail } from "./_goalapi.js";
import { isHighlightlyDetail, highlightlyDetail } from "./_highlightly.js";
import { isKickoffOdds, kickoffOdds } from "./_kickoff.js";
import { sameLeague } from "./_sameLeague.js";
import { fillScores, missingResult } from "./_fillScores.js";
import { saveAnswer, savedAnswer } from "./_stale.js";
import { rememberCrests, withCrests } from "./_crests.js";

const API_BASE = "https://v3.football.api-sports.io";

// endpoint -> edge cache lifetime in seconds
const MIN = 60, HOUR = 3600, DAY = 86400;
const ENDPOINT_TTL = {
  leagues: 3 * DAY,
  teams: 3 * DAY,
  "teams/statistics": HOUR,
  venues: 365 * DAY,
  players: DAY,
  "players/profiles": DAY,
  "players/squads": DAY,
  "players/topscorers": HOUR,
  "players/topassists": HOUR,
  "players/topyellowcards": HOUR,
  "players/topredcards": HOUR,
  standings: 10 * MIN,
  fixtures: 30,
  "fixtures/headtohead": 12 * HOUR,
  "fixtures/rounds": 12 * HOUR,
  "fixtures/events": 30,
  "fixtures/lineups": 30,
  "fixtures/statistics": 30,
  "fixtures/players": 30,
  odds: 60,
  "players/seasons": DAY,
  "teams/seasons": DAY,
  coachs: 3 * DAY,
  trophies: 3 * DAY,
  transfers: DAY,
  injuries: 30 * MIN,
};


const LIVE = new Set(["1H", "HT", "2H", "ET", "BT", "P", "LIVE", "INT", "SUSP"]);
const OVER = new Set(["FT", "AET", "PEN"]);
const DETAILS = new Set(["fixtures/events", "fixtures/lineups", "fixtures/statistics", "fixtures/players"]);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// How long the shared (edge) cache may keep an answer, in seconds. Everyone shares this cache, so it is where a
// football API call is saved for ALL users at once. The idea: the less likely an answer is to change, the longer it
// stays. Decided from the answer itself, so it can never be longer than the data allows.
export function ttlFor(endpoint, params, data, now = Date.now(), settled = false) {
  const base = ENDPOINT_TTL[endpoint];
  const rows = Array.isArray(data) ? data : [];
  const statusOf = (fx) => fx?.fixture?.status?.short;
  const kickoff = (fx) => new Date(fx?.fixture?.date).getTime();

  if (endpoint === "fixtures" && rows.length) {
    if (rows.some((fx) => LIVE.has(statusOf(fx)))) return base; // something is live: keep it fresh
    if (rows.every((fx) => OVER.has(statusOf(fx)))) {
      const newest = Math.max(...rows.map(kickoff));
      if (now - newest > 3 * HOUR * 1000) return params.id || params.date ? DAY : 6 * HOUR; // long over: final (a score correction is rare)
      return 10 * MIN;                                                              // just finished: corrections and stats settle
    }
    const upcoming = rows.filter((fx) => statusOf(fx) === "NS").map(kickoff).filter(Number.isFinite);
    if (upcoming.length) {
      const next = Math.min(...upcoming) - now;
      if (next < 10 * MIN * 1000) return base;                  // about to start
      return clamp(Math.floor(next / 4000), 2 * MIN, 10 * MIN); // a quarter of the wait, between 2 and 10 minutes
    }
    return 2 * MIN;
  }
  if (endpoint === "fixtures" && params.date && !rows.length) return 10 * MIN; // nothing scheduled (yet)

  // Details of a match the app knows ended more than 3 hours ago never change. Capped at 30 minutes on purpose:
  // the hint comes from the browser, so it must not be able to keep live data for long.
  if (DETAILS.has(endpoint) && settled) return 30 * MIN;

  if (endpoint === "standings") {
    if (Number(params.season) && Number(params.season) < new Date(now).getUTCFullYear() - (new Date(now).getUTCMonth() < 6 ? 1 : 0)) return 7 * DAY; // a finished season
    const updates = rows.flatMap((r) => (r?.league?.standings || []).flat()).map((row) => new Date(row?.update).getTime()).filter(Number.isFinite);
    if (updates.length) return clamp(Math.floor((now - Math.max(...updates)) / 12000), base, HOUR); // a table that has been quiet for a day can wait up to an hour
  }
  return base;
}

const ALLOWED_PARAMS = new Set([
  "id", "ids", "search", "league", "season", "team", "date", "timezone", "next",
  "last", "fixture", "h2h", "live", "current", "page", "venue", "country", "type",
  "player", "coach", "from", "to", "round", "status",
  "settled", // proxy-only hint (never sent to the provider): the app knows this match ended long ago
]);

const MAX_PARAM_LENGTH = 120;

const inflight = new Map(); // endpoint + query -> the provider request already under way on this instance

// One provider request, turned into what we send back: { status, cache, body }.
// A free plan refuses some parameters (Last, Next) every time. Remember that for a while, so screens that use them
// don't spend the daily quota on answers that are already known.
const refused = new Map(); // parameter -> retry after (ms)
const REFUSAL_MS = 6 * 3600 * 1000;
function noteRefusal(why) {
  const named = why.kind === "plan" && String(why.text).match(/the (Last|Next) parameter/i);
  if (named) refused.set(named[1].toLowerCase(), Date.now() + REFUSAL_MS);
}

async function ask(apiKey, endpoint, params, settled) {
  const response = await fetch(API_BASE + "/" + endpoint + (params.toString() ? "?" + params : ""), {
    headers: { "x-apisports-key": apiKey, Accept: "application/json" },
    signal: AbortSignal.timeout(4500), // a hanging provider must leave time for the other sources
  });

  const data = await response.json().catch(() => null);
  // The provider reports what is left. Stop BEFORE the limit is hit: asking after it is what gets accounts blocked.
  const left = (name) => { const v = response.headers?.get?.(name); return v == null || v === "" ? null : Number(v); };
  const dayLeft = left("x-ratelimit-requests-remaining"), minuteLeft = left("x-ratelimit-remaining");
  const dayFloor = Math.max(0, Number(process.env.FOOTBALL_PROXY_FLOOR ?? 5) || 0);
  if (dayLeft !== null && Number.isFinite(dayLeft) && dayLeft <= dayFloor) await tripBreaker("quota");
  else if (minuteLeft !== null && Number.isFinite(minuteLeft) && minuteLeft <= 0) await tripBreaker("rate", Date.now() - 45_000); // ~20 s
  // Every request that reaches here used one provider call (edge-cached answers never get here).
  await recordUsage("proxy", endpoint, 1, !response.ok || (data?.errors && Object.keys(data.errors).length) ? 1 : 0);

  if (data?.errors && Object.keys(data.errors).length) {
    // The provider's own words ("account suspended", "limit reached", ...) go to the admin panel only. The visitor
    // gets a generic message: nothing about our provider, plan or account leaves the server.
    const why = classifyError(data.errors, response.status);
    noteRefusal(why);
    await recordServiceError("football", why.kind, endpoint, why.text, response.status);
    console.error("Football data provider refused a request:", why.kind);
    await tripBreaker(why.kind); // limit / suspended / key: stop asking for a while (shared between instances)
    const rateLimited = why.kind === "rate" || why.kind === "quota";
    // When the limit is hit every visitor would otherwise hit the provider again; let the edge answer for a minute.
    return {
      status: rateLimited ? 429 : 502,
      cache: rateLimited ? "public, s-maxage=60" : null,
      body: { error: "Football data is unavailable right now.", code: rateLimited ? "FOOTBALL_API_RATE_LIMIT" : "FOOTBALL_API_PROVIDER_ERROR" },
    };
  }

  if (!response.ok) {
    const why = classifyError(null, response.status);
    await tripBreaker(why.kind);
    await recordServiceError("football", why.kind, endpoint, why.text, response.status);
    console.error("Football data provider answered HTTP", response.status);
    return { status: response.status >= 500 ? 502 : response.status === 429 ? 429 : 502, cache: null, body: { error: "Football data is unavailable right now.", code: "FOOTBALL_API_HTTP_ERROR" } };
  }

  const ttl = ttlFor(endpoint, Object.fromEntries(params), data?.response, Date.now(), settled);
  await saveAnswer(endpoint, params, data?.response);
  if (endpoint === "fixtures") await rememberCrests(data?.response);
  // Pass `response` through untouched: it is an array for most endpoints but a
  // single object for teams/statistics (flattening it to [] hid team stats).
  return { status: 200, cache: "public, s-maxage=" + ttl + ", stale-while-revalidate=" + Math.min(ttl * 4, 7 * DAY), body: data?.response ?? [] };
}

// GOAL (api/_goalapi.js) and KickoffAPI (api/_kickoff.js) answer day and live lists when chosen as primary, or when
// API-Football can't or is switched off. Their answers have API-Football's shape; X-Data-Source says where they came from.
// -> the first answer from the given sources, or null. Reads the same whitelisted query the proxy uses.
async function otherFor(req, ids, { allowEmpty = true } = {}) {
  const raw = req.query?.endpoint;
  const endpoint = String(Array.isArray(raw) ? raw[0] : raw || "").replace(/^\/+|\/+$/g, "");
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(req.query || {})) {
    if (k === "endpoint" || k === "settled" || v == null || !ALLOWED_PARAMS.has(k)) continue;
    for (const item of Array.isArray(v) ? v : [v]) params.append(k, String(item).slice(0, MAX_PARAM_LENGTH));
  }
  // An empty DAY list may just be a gap in that source, so the next one is asked too. Live lists are often truly
  // empty and are polled often, so their first answer stands (the small allowances would not last).
  let empty = null;
  for (const id of ids) {
    if (!SECONDARY[id]) continue;
    try {
      const answer = await SECONDARY[id](endpoint, params, { allowEmpty });
      if (!answer) continue;
      if (answer.body.length || !params.has("date")) {
        let body = answer.body;
        if (params.has("date")) { // results this source is missing are looked for in the ones after it
          for (const next of ids.filter((other) => other !== id)) {
            if (!SECONDARY[next] || !body.some((fx) => missingResult(fx))) continue;
            const more = await SECONDARY[next](endpoint, params, { allowEmpty: false }).catch(() => null);
            if (more) body = fillScores(body, more.body);
          }
        }
        return { ...answer, body: await withCrests(body.map(sameLeague)) };
      }
      empty ||= answer;
    } catch { /* try the next one */ }
  }
  return empty;
}

function sendOther(res, answer) {
  res.setHeader("Cache-Control", answer.cache);
  res.setHeader("X-Data-Source", answer.source);
  return res.status(200).json(answer.body);
}

// API-Football can't answer: a saved copy of its earlier answer is better than an error.
async function sendSaved(req, res) {
  const endpoint = String([req.query?.endpoint].flat()[0] || "").replace(/^\/+|\/+$/g, "");
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(req.query || {})) {
    if (k === "endpoint" || k === "settled" || v == null) continue;
    if (!ALLOWED_PARAMS.has(k)) return false;
    for (const item of [v].flat()) params.append(k, String(item).slice(0, MAX_PARAM_LENGTH));
  }
  const body = await savedAnswer(endpoint, params);
  if (!body) return false;
  sendOther(res, { body, source: "saved", cache: "public, s-maxage=60" });
  return true;
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = String(process.env.SCOUTWAVE_FOOTBALL_API_KEY || "").trim();
  const order = providerOrder(await providerSettings());

  // A Highlightly match has its own id: only Highlightly can answer for it, so API-Football is never asked.
  const wanted = String([req.query?.endpoint].flat()[0] || "");
  const match = String([req.query?.fixture].flat()[0] || "");
  if (isHighlightlyDetail(wanted, match)) {
    const detail = order.includes("highlightly") ? await highlightlyDetail(wanted, match) : null;
    if (detail) return sendOther(res, detail);
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).json({ error: "Football data is unavailable right now.", code: "FOOTBALL_API_PROVIDER_ERROR" });
  }
  // A GOAL match is asked for by GOAL's own id (`ref`), and only GOAL can answer: API-Football is never asked.
  const ref = String([req.query?.ref].flat()[0] || "");
  if (ref) {
    let detail = null;
    if (isKickoffOdds(wanted, ref)) detail = order.includes("kickoff") ? await kickoffOdds(ref) : null;
    else if (order.includes("goal") && isGoalDetail(wanted, ref)) detail = await goalDetail(wanted, ref);
    if (detail) return sendOther(res, detail);
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).json({ error: "Football data is unavailable right now.", code: "FOOTBALL_API_PROVIDER_ERROR" });
  }
  const others = order.filter((id) => id !== "apifootball");
  const mainOff = !order.includes("apifootball");
  if (mainOff || !apiKey) { // API-Football is switched off or has no key: the others answer what they can
    const early = await otherFor(req, others);
    if (early) return sendOther(res, early);
  }
  if ((mainOff || !apiKey) && (await sendSaved(req, res))) return;
  if (mainOff) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).json({ error: "Football data is unavailable right now.", code: "FOOTBALL_API_PROVIDER_ERROR" });
  }
  if (!apiKey) {
    console.error("Football data is not configured: the provider key is missing.");
    await recordServiceError("football", "config", "-", "SCOUTWAVE_FOOTBALL_API_KEY is not set in Supabase", 503);
    return res.status(503).json({ error: "Football data is unavailable right now.", code: "FOOTBALL_API_PROVIDER_ERROR" });
  }

  const rawEndpoint = req.query?.endpoint;
  const endpoint = String(Array.isArray(rawEndpoint) ? rawEndpoint[0] : rawEndpoint || "").replace(/^\/+|\/+$/g, "");

  if (!Object.prototype.hasOwnProperty.call(ENDPOINT_TTL, endpoint)) {
    return res.status(400).json({ error: "Bad request.", code: "INVALID_ENDPOINT" });
  }

  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(req.query || {})) {
    if (key === "endpoint" || value == null) continue;
    if (!ALLOWED_PARAMS.has(key)) {
      return res.status(400).json({ error: "Bad request.", code: "INVALID_PARAMETER" });
    }
    if (key === "settled") continue; // read below, never forwarded
    for (const item of Array.isArray(value) ? value : [value]) {
      const str = String(item);
      if (str.length > MAX_PARAM_LENGTH) {
        return res.status(400).json({ error: "Bad request.", code: "INVALID_PARAMETER" });
      }
      params.append(key, str);
    }
  }

  const key = endpoint + "?" + params.toString() + (req.query?.settled === "1" ? "&settled" : "");
  // Cached answers never reach this point (the edge serves them). Everything that does would be a provider call:
  // while the provider is refusing us, don't make it. Answer at once and tell the app how long to wait.
  // Also look at today's usage first (free status call, remembered for 20 s): visitors, the prediction jobs and push
  // alerts share one quota, so this instance can't know from its own calls alone how much is left.
  const ahead = order.slice(0, order.indexOf("apifootball")); // sources preferred over API-Football
  if (ahead.length) { // an empty or failed answer is checked with API-Football
    const first = await otherFor(req, ahead, { allowEmpty: false });
    if (first) return sendOther(res, first);
  }
  if ([...params.keys()].some((name) => refused.get(name) > Date.now())) {
    const rescue = await otherFor(req, others);
    if (rescue) return sendOther(res, rescue);
    if (await sendSaved(req, res)) return;
    res.setHeader("Cache-Control", "no-store");
    return res.status(502).json({ error: "Football data is unavailable right now.", code: "FOOTBALL_API_PROVIDER_ERROR" });
  }
  const floor = Math.max(0, Number(process.env.FOOTBALL_PROXY_FLOOR ?? 5) || 0);
  let paused = await breakerOpen();
  if (paused?.kind === "quota" && (await quotaReturned(footballStatus, { floor }))) paused = null;
  const open = paused || (await usageGate(footballStatus, { floor }));
  if (open) {
    const rescue = await otherFor(req, others); // API-Football is refusing us: another source may still answer day and live lists
    if (rescue) return sendOther(res, rescue);
    if (await sendSaved(req, res)) return;
    const limit = open.kind === "quota" || open.kind === "rate";
    res.setHeader("Retry-After", String(open.retryAfter));
    res.setHeader("Cache-Control", "no-store");
    return res.status(limit ? 429 : 502).json({ error: "Football data is unavailable right now.", code: limit ? "FOOTBALL_API_RATE_LIMIT" : "FOOTBALL_API_PROVIDER_ERROR", retryAfter: open.retryAfter });
  }
  try {
    // Many visitors can ask for the same thing in the same second, for example when a cached answer has just
    // expired. This server instance asks the provider once and gives everyone that answer.
    let job = inflight.get(key);
    if (!job) { job = ask(apiKey, endpoint, params, req.query?.settled === "1").finally(() => inflight.delete(key)); inflight.set(key, job); }
    const answer = await job;
    if (answer.status === 429 || answer.status === 502) { // the provider just refused this request
      const rescue = await otherFor(req, others);
      if (rescue) return sendOther(res, rescue);
      if (await sendSaved(req, res)) return;
    }
    if (answer.cache) res.setHeader("Cache-Control", answer.cache);
    if (answer.status === 429 || answer.status === 502) res.setHeader("Retry-After", "60");
    return res.status(answer.status).json(answer.body);
  } catch (error) {
    console.error("Football API proxy error:", error);
    await recordServiceError("football", "network", endpoint, String(error?.message || error), null);
    const rescue = await otherFor(req, others);
    if (rescue) return sendOther(res, rescue);
    if (await sendSaved(req, res)) return;
    return res.status(502).json({
      error: "Football data is unavailable right now.",
      code: "FOOTBALL_API_NETWORK_ERROR",
    });
  }
}
