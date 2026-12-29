// GOAL API (goal-api.com) as a second source of football data. The app talks to /api/football and expects API-Football's
// shapes, so this file asks GOAL and answers in those shapes (see _goalMap.js). Only what both providers share cleanly is
// served from here: fixtures for a day, and live matches. Everything else (standings, lineups, a team's fixtures, ...)
// still comes from API-Football, because GOAL's ids are a different id space.
//
//   GOAL_API_KEY    the key from goal-api.com/dashboard. Without it nothing here runs.
//   GOAL_API_MODE   fallback (default): used only when API-Football can't answer (no key, limit reached, suspended, error)
//                   first: GOAL answers day and live lists, API-Football is the fallback (saves its small daily allowance)
//                   off: never used
//   GOAL_API_BASE   override for testing; default https://api.goal-api.com/v1
// Contract (docs): Authorization: Bearer <key>; { success, data, pagination } envelope; X-RateLimit-* headers; 429 with
// Retry-After; data pages of up to 100 rows (limit / offset).
import { awaitingResult } from "./_overdue.js";
import { noteQuota, takeQuota } from "./_quota.js";
import { env } from "./_admin.js";
import { recordUsage } from "./_usage.js";
import { recordServiceError } from "./_errors.js";
import { mapFixtures, mapLineups, mapEvents } from "./_goalMap.js";
import { toOddsBody } from "./_odds.js";

const BASE = () => (env("GOAL_API_BASE") || "https://api.goal-api.com/v1").replace(/\/+$/, "");
export const goalMode = () => { const m = String(env("GOAL_API_MODE") || "fallback").toLowerCase(); return m === "first" || m === "off" ? m : "fallback"; };
export const goalConfigured = () => String(env("GOAL_API_KEY") || "").trim() !== "" && goalMode() !== "off";

const MAX_PAGES = 4, PAGE = 100;
// The football function has the default 10 s limit and may already have spent time on API-Football, so GOAL gets 5 s in
// total (GOAL_API_TIMEOUT_MS), shared by all its pages.
const BUDGET_MS = () => Math.max(100, Number(env("GOAL_API_TIMEOUT_MS")) || 5000);
let pausedUntil = 0; // this instance stops asking GOAL after it said "limit reached" (until its reset) or rejected the key
const pausedLabels = new Map(); // one kind of request GOAL's plan doesn't include (402): only that is left alone, the rest keeps working
export const resetGoal = () => { pausedUntil = 0; pausedLabels.clear(); };

// One GET. -> { ok, status, data, pagination, remaining } or { ok:false, kind, text, status }. Never throws.
export async function goalGet(path, params = {}, timeoutMs = BUDGET_MS()) {
  const key = String(env("GOAL_API_KEY") || "").trim();
  const url = new URL(BASE() + path);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
  if (!(await takeQuota("goal", 5))) return { ok: false, status: 429, kind: "rate", text: "Skipped: almost no GOAL API requests left" };
  let res;
  try {
    res = await fetch(url, { headers: { Authorization: "Bearer " + key, Accept: "application/json" }, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    return { ok: false, status: 0, kind: "network", text: String(error?.message || error) };
  }
  const body = await res.json().catch(() => null);
  await noteQuota("goal", res.headers?.get?.("x-ratelimit-remaining"), res.headers?.get?.("x-ratelimit-limit"), res.headers?.get?.("x-ratelimit-reset"));
  const header = (n) => { const v = res.headers?.get?.(n); return v == null || v === "" ? null : Number(v); };
  const remaining = header("x-ratelimit-remaining"), reset = header("x-ratelimit-reset");
  // Stop BEFORE the allowance is used up, as with API-Football: asking after it is what gets accounts blocked.
  if (remaining !== null && remaining <= 5 && reset) pausedUntil = Math.max(pausedUntil, (reset > 1e11 ? reset : reset * 1000));
  if (res.status === 429) pausedUntil = Math.max(pausedUntil, Date.now() + Math.max(30, header("retry-after") || 60) * 1000);
  if (!res.ok || body?.success === false) {
    const text = String(body?.message ?? body?.error ?? "HTTP " + res.status);
    const kind = res.status === 402 || /plan_upgrade/i.test(String(body?.code ?? body?.error?.code ?? "")) ? "plan" : res.status === 401 || res.status === 403 ? "key" : res.status === 429 ? "rate" : res.status >= 500 ? "server" : "other";
    if (kind === "key") pausedUntil = Math.max(pausedUntil, Date.now() + 30 * 60 * 1000);
    return { ok: false, status: res.status, kind, text };
  }
  return { ok: true, status: res.status, data: body?.data ?? [], pagination: body?.pagination || null, remaining };
}

// Which requests GOAL can answer. -> { path, label, cache(rows) } or null.
function plan(endpoint, params) {
  if (endpoint !== "fixtures") return null;
  const keys = [...params.keys()].filter((k) => k !== "timezone" && k !== "settled");
  if (keys.length === 1 && keys[0] === "date" && /^\d{4}-\d{2}-\d{2}$/.test(params.get("date"))) {
    return { path: "/fixtures/date/" + params.get("date"), label: "fixtures/date", cache: (rows) => (rows.some((r) => !["NS", "FT", "AET", "PEN", "PST", "CANC"].includes(r.fixture.status.short)) ? 30 : 120) };
  }
  if (keys.length === 1 && keys[0] === "live" && params.get("live") === "all") return { path: "/fixtures/live", label: "fixtures/live", cache: () => 30 };
  return null;
}
export const goalCanServe = (endpoint, params) => plan(endpoint, params) !== null;

// -> { status, cache, body } in the proxy's own terms (body = array of API-Football fixtures), or null when GOAL can't
// help: not configured, paused, an unsupported request, an error, rows that could not be read, or (allowEmpty false, used
// in "first" mode) an empty answer, which API-Football should be asked about.
export async function goalServes(endpoint, params, { allowEmpty = true } = {}) {
  if (!goalConfigured() || Date.now() < pausedUntil) return null;
  const p = plan(endpoint, params);
  if (!p || Date.now() < (pausedLabels.get(p.label) || 0)) return null;
  const rows = [];
  const deadline = Date.now() + BUDGET_MS();
  let calls = 0;
  for (let page = 0; page < MAX_PAGES; page++) {
    const left = deadline - Date.now();
    if (left < 150) { await recordServiceError("goal", "timeout", p.label, "Ran out of time paging through the matches", null); return null; } // half a day is not an answer
    const got = await goalGet(p.path, { limit: PAGE, offset: page * PAGE }, left);
    calls++;
    if (!got.ok) {
      await recordUsage("goal", p.label, calls, 1);
      await recordServiceError("goal", got.kind, p.label, got.text, got.status || null);
      if (got.kind === "plan") pausedLabels.set(p.label, Date.now() + 6 * 3600 * 1000); // PLAN_UPGRADE_REQUIRED: not on this plan, so stop asking for this one
      return null;
    }
    const batch = Array.isArray(got.data) ? got.data : [];
    rows.push(...batch);
    if (batch.length < PAGE) break; // a short page is the last one (the shape of `pagination` is not relied on)
  }
  await recordUsage("goal", p.label, calls, 0);
  const mapped = mapFixtures(rows);
  if (!mapped.length && (!allowEmpty || rows.length)) return null; // unreadable rows are not passed off as "no matches"
  const ttl = awaitingResult(mapped) ? Math.min(p.cache(mapped), 120) : p.cache(mapped);
  return { status: 200, cache: "public, s-maxage=" + ttl + ", stale-while-revalidate=" + ttl * 4, body: mapped, source: "goal" };
}

// Lineups and events of one GOAL match, asked for by GOAL's own id (`ref`). -> the same answer shape as goalServes, or null.
const mapOdds = (rows) => toOddsBody((Array.isArray(rows) ? rows : []).map((r) => ({ book: r?.bookmaker, h: r?.odd1, d: r?.oddX, a: r?.odd2 })));
const DETAIL = {
  odds: { paths: ["odds"], map: mapOdds },
  "fixtures/lineups": { paths: ["lineups"], map: mapLineups },
  "fixtures/events": { paths: ["events", "cards"], map: mapEvents },
};
export const isGoalDetail = (endpoint, ref) => Object.prototype.hasOwnProperty.call(DETAIL, endpoint) && /^[A-Za-z0-9_-]{1,64}$/.test(ref);

export async function goalDetail(endpoint, ref) {
  if (!goalConfigured() || Date.now() < pausedUntil || Date.now() < (pausedLabels.get(endpoint) || 0)) return null;
  const { paths, map } = DETAIL[endpoint];
  const got = await Promise.all(paths.map((p) => goalGet("/fixtures/" + ref + "/" + p)));
  const failed = got.find((g) => !g.ok);
  await recordUsage("goal", endpoint, paths.length, failed ? 1 : 0);
  if (failed) {
    await recordServiceError("goal", failed.kind, endpoint, failed.text, failed.status || null);
    if (failed.kind === "plan" && got.every((g) => !g.ok)) pausedLabels.set(endpoint, Date.now() + 6 * 3600 * 1000);
    if (got.every((g) => !g.ok)) return null;
  }
  const body = map(...got.map((g) => (g.ok ? g.data : [])));
  if (failed && !body.length) return null; // half an answer with nothing in it is not "no events"
  const ttl = body.length && !failed ? 120 : 60;
  return { status: 200, cache: "public, s-maxage=" + ttl + ", stale-while-revalidate=" + ttl * 4, body, source: "goal" };
}
