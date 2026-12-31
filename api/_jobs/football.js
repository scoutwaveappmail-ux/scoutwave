// Football API client: request budget, caching.
import { env, sb, HttpError } from "../_admin.js";
import { recordUsage } from "../_usage.js";
import { classifyError, recordServiceError } from "../_errors.js";
import { q } from "../_query.js";
import { apiFootballOn } from "../_providers.js";

const BASE = "https://v3.football.api-sports.io";
const num = (name, fallback) => { const v = Number(env(name)); return Number.isFinite(v) && env(name) !== "" ? v : fallback; };
const headerNum = (res, name) => { const raw = res?.headers?.get?.(name); if (raw === null || raw === undefined || String(raw).trim() === "") return null; const n = Number(raw); return Number.isFinite(n) ? n : null; };

// ---------------------------------------------------------------------------
// Football API with a hard call budget (every counted request goes through here)
// ---------------------------------------------------------------------------
export async function footballStatus() {
  const key = env("SCOUTWAVE_FOOTBALL_API_KEY");
  if (!key) throw new HttpError(503, "Football data is unavailable right now.");
  const ask = () => fetch(BASE + "/status", { headers: { "x-apisports-key": key }, signal: AbortSignal.timeout(6000) }).catch(() => null); // free: not counted
  const res = (await ask()) || (await ask()); // one retry: without this figure the jobs buy nothing
  const body = await res?.json().catch(() => null), r = body?.response;
  if (!r || Array.isArray(r)) {
    const why = Object.values(body?.errors || {}).join(" ").slice(0, 200);
    throw Object.assign(new HttpError(502, "Football data is unavailable right now."), { why: why || (res ? "status " + res.status : "no answer") });
  }
  return { used: Number(r.requests?.current) || 0, limit: Number(r.requests?.limit_day) || 0, plan: String(r.subscription?.plan || "") };
}

// Budget = what the football API still has today, minus what must stay free for the app (live scores, match pages,
// match pages). The daily limit comes from the status check, so the same rules fit any plan:
//   PREDICT_KEEP_FREE_SHARE (default 0.3)  share of the day's limit that is never touched by these jobs
//   PREDICT_MAX_SHARE       (default 0.4)  most one prediction run may spend, as a share of the day's limit
//   GRADE_MAX_SHARE         (default 0.15) the same for the grading run
//   PREDICT_RESERVE         (default 1)    a few extra requests held back on top
//   PREDICT_MAX_CALLS       (default 300)  safety ceiling per run; PREDICT_QUOTA_SHARE (default 1) can hold more back
// A low quota never crashes anything: the job spends what it may on the most important matches and tomorrow's run
// carries on (matches already recorded are skipped). Saved data (the api_cache table) costs no requests.
// While the run goes on, every answer reports how many requests are left today (visitors use the same quota),
// and footballFresh stops at the floor, so the day's limit is never reached by these jobs.
export async function makeBudget({ job = "predict" } = {}) {
  let left = null, limit = 0, plan = "", statusError = "";
  try { const status = await footballStatus(); limit = status.limit; const n = status.limit - status.used; left = Number.isFinite(n) ? Math.max(0, n) : null; plan = status.plan; }
  catch (e) { if (e?.status === 503) throw e; /* no key: nothing can work */ statusError = e?.why || "no answer"; }
  const ceiling = Math.max(0, Math.floor(num("PREDICT_MAX_CALLS", 300)));
  const reserve = Math.max(0, Math.floor(num("PREDICT_RESERVE", 1)));
  const share = Math.max(0, Math.min(1, num("PREDICT_QUOTA_SHARE", 1)));
  const keepShare = Math.max(0, Math.min(0.9, num("PREDICT_KEEP_FREE_SHARE", 0.3)));
  const maxShare = Math.max(0, Math.min(1, job === "grade" ? num("GRADE_MAX_SHARE", 0.15) : num("PREDICT_MAX_SHARE", 0.4)));
  const budget = { calls: 0, spent: 0, quotaLeft: left, dayLeft: left, dailyLimit: limit || null, keptFree: 0, floor: null, reserve, plan, statusError };
  // Works out what may be spent once the remaining figure is known. `used` = requests already made by this run.
  budget.apply = (remaining, dayLimit, used = 0) => {
    budget.keptFree = dayLimit > 0 ? Math.ceil(dayLimit * keepShare) : 0;
    budget.floor = budget.keptFree + reserve; // requests that must still be left when the job stops
    budget.dailyLimit = dayLimit || null;
    budget.calls = Math.max(used, Math.min(ceiling, used + Math.floor(Math.max(0, remaining - budget.floor) * share), Math.floor(dayLimit * maxShare)));
  };
  // If the status check fails, one request is allowed: its reply says how many are left (and the provider
  // itself refuses it when there are none), so the run never spends an amount nobody has counted.
  if (left === null) budget.calls = Math.min(1, ceiling); else budget.apply(left, limit);
  return budget;
}

// Slow-moving answers are remembered for a few minutes inside a running function instance, so pressing "Record
// predictions now" twice (or cron + a manual run) doesn't pay twice. Free: they don't count against the budget.
// Only a season's table and a season's finished matches qualify; the day's not-started list is always fetched fresh.
const memo = new Map();
const memoMs = () => { const v = Number(env("PREDICT_MEMO_SECONDS")); return (Number.isFinite(v) && env("PREDICT_MEMO_SECONDS") !== "" ? v : 600) * 1000; };
const memoable = (endpoint, params) => endpoint === "standings" || (endpoint === "fixtures" && params.league && params.season);

// Second layer, shared between runs and instances: the api_cache table (migration 009). Optional: if the table
// isn't there, or Supabase hiccups, the job just fetches. Only a compact copy is kept (what the models read).
const keepMinutes = () => { const v = Number(env("PREDICT_CACHE_MINUTES")); return env("PREDICT_CACHE_MINUTES") !== "" && Number.isFinite(v) ? v : 180; };
const compact = (endpoint, data) => (endpoint === "fixtures"
  ? { response: (data.response || []).map((fx) => ({ fixture: { id: fx.fixture?.id, date: fx.fixture?.date, status: { short: fx.fixture?.status?.short } }, league: { id: fx.league?.id, name: fx.league?.name, season: fx.league?.season }, teams: { home: { id: fx.teams?.home?.id, name: fx.teams?.home?.name }, away: { id: fx.teams?.away?.id, name: fx.teams?.away?.name } }, goals: fx.goals, score: { fulltime: fx.score?.fulltime } })) }
  : endpoint === "predictions"
    ? { response: (data.response || []).slice(0, 1).map((it) => { const slim = (t) => ({ id: t?.id, name: t?.name, league: { form: t?.league?.form, fixtures: t?.league?.fixtures && { played: t.league.fixtures.played, wins: t.league.fixtures.wins, draws: t.league.fixtures.draws, loses: t.league.fixtures.loses }, goals: t?.league?.goals && { for: { total: t.league.goals.for?.total }, against: { total: t.league.goals.against?.total } } } }); return { predictions: { percent: it.predictions?.percent }, teams: { home: slim(it.teams?.home), away: slim(it.teams?.away) } }; }) }
    : { response: data.response });
export const storedGet = async (key, minutes = keepMinutes()) => {
  if (minutes <= 0 || !env("SUPABASE_SERVICE_ROLE_KEY")) return null;
  try {
    const rows = await sb(`/rest/v1/api_cache?key=eq.${q.text(key)}&select=data,fetched_at&limit=1`);
    const r = Array.isArray(rows) ? rows[0] : null;
    return r && Date.now() - new Date(r.fetched_at).getTime() < minutes * 60000 ? r.data : null;
  } catch { return null; }
};
export const storedPut = async (key, data, minutes = keepMinutes()) => {
  if (minutes <= 0 || !env("SUPABASE_SERVICE_ROLE_KEY")) return;
  try { await sb("/rest/v1/api_cache?on_conflict=key", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: [{ key, data, fetched_at: new Date().toISOString() }] }); } catch { /* optional */ }
};
export const clearMemo = () => memo.clear(); // for tests

// opts.cacheMinutes: also remember this answer (in memory and in api_cache) for that long. Used for the not-started
// lists of days further away, which change slowly, so a daily run doesn't re-buy them every time.
export async function football(budget, endpoint, params, source = "cron", opts = {}) {
  const minutes = opts.cacheMinutes ?? keepMinutes();
  const key = opts.cacheMinutes ? endpoint + "?" + JSON.stringify(Object.entries(params).sort())
    : memoable(endpoint, params) ? endpoint + "?" + JSON.stringify(Object.entries(params).sort()) : null;
  if (key && memoMs() > 0) { const hit = memo.get(key); if (hit && Date.now() - hit.at < Math.min(memoMs(), minutes * 60000)) return hit.data; }
  if (key) { const saved = await storedGet(key, minutes); if (saved) { memo.set(key, { at: Date.now(), data: saved }); return saved; } }
  const data = await footballFresh(budget, endpoint, params, source);
  if (key && data) {
    if (memoMs() > 0) { memo.set(key, { at: Date.now(), data }); if (memo.size > 200) memo.delete(memo.keys().next().value); }
    await storedPut(key, compact(endpoint, data), minutes);
  }
  return data;
}

// Why a football API call failed, in plain terms. The API answers 200 with an "errors" object (for example
// { plan: "Free plans do not have access to this season..." } or { rateLimit: "Too many requests..." }).
//   plan  = the subscription does not cover this request (a season, a date range, an endpoint): retrying cannot help
//   rate  = too many requests per minute: wait a few seconds
//   quota = the daily allowance is used up

// A serverless function can be frozen once it answers, so error records are waited for, not left running.
async function footballFresh(...args) {
  try { return await footballAsk(...args); }
  finally { await Promise.all((args[0].errorWrites || []).splice(0)); }
}

async function footballAsk(budget, endpoint, params, source) {
  if (!(await apiFootballOn())) { budget.lastError = { endpoint, kind: "other", text: "API-Football is switched off in the admin dashboard" }; return null; }
  if (budget.spent >= budget.calls) return null; // out of budget: caller carries on with what it has
  // Visitors share the day's quota: if what is left has fallen to the floor, stop buying (free, no request needed).
  if (budget.floor != null && budget.dayLeft != null && budget.dayLeft <= budget.floor) { budget.stoppedForQuota = true; budget.lastError = { endpoint, kind: "quota", text: "kept free for the app" }; return null; }
  budget.spent++;
  // Counted before asking, so calls running side by side cannot overshoot what is left.
  const expected = budget.dayLeft == null ? null : Math.max(0, budget.dayLeft - 1);
  budget.dayLeft = expected;
  const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null)).toString();
  const note = (kind, text) => {
    budget.lastError = { endpoint, kind, text };
    const log = (budget.errorLog ||= {});
    const row = (log[endpoint] ||= { count: 0, kind, message: text });
    row.count++;
    if (row.count === 1) (budget.errorWrites ||= []).push(recordServiceError("predict", kind, endpoint, text, null)); // once per endpoint per run: the admin Errors page
  };
  let res;
  try {
    res = await fetch(`${BASE}/${endpoint}?${query}`, { headers: { "x-apisports-key": env("SCOUTWAVE_FOOTBALL_API_KEY"), Accept: "application/json" }, signal: AbortSignal.timeout(10000) });
  } catch { note("other", "no answer from the football data service"); await recordUsage(source, endpoint, 1, 1); return null; }
  const data = await res.json().catch(() => null);
  const hasErrors = data?.errors && (Array.isArray(data.errors) ? data.errors.length : Object.keys(data.errors).length);
  const failed = !res.ok || !data || hasErrors;
  // The per-minute allowance, when the service reports it: lets a caller slow down before being refused.
  budget.minuteLeft = headerNum(res, "x-ratelimit-remaining");
  const dayLeft = headerNum(res, "x-ratelimit-requests-remaining"); // the whole day's remaining requests, visitors included
  if (dayLeft !== null) budget.dayLeft = expected == null ? dayLeft : Math.min(dayLeft, budget.dayLeft);
  if (budget.floor == null && dayLeft !== null) { // the probe came back with the balance: plan the rest of the run
    budget.quotaLeft = dayLeft; budget.dayLeft = dayLeft;
    budget.apply(dayLeft, headerNum(res, "x-ratelimit-requests-limit") || 0, budget.spent);
  }
  if (failed) { const why = classifyError(data?.errors, res.status); note(why.kind, why.text); } else budget.lastError = null;
  await recordUsage(source, endpoint, 1, failed ? 1 : 0);
  return failed ? null : data;
}

// A season's goals for / against for the two teams of a match, from the per-match prediction answer, shaped like
// league table rows so the same model can use them. One request per match instead of one per league: this is
// how predictions work when the plan cannot read league tables.
export function rowsFromPredictions(item) {
  const out = [];
  const n = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
  for (const side of ["home", "away"]) {
    const t = item?.teams?.[side], lg = t?.league;
    if (!t?.id || !lg?.fixtures?.played || !lg?.goals?.for?.total || !lg?.goals?.against?.total) continue;
    const split = (k) => ({
      played: n(lg.fixtures.played[k]), win: n(lg.fixtures.wins?.[k]), draw: n(lg.fixtures.draws?.[k]), lose: n(lg.fixtures.loses?.[k]),
      goals: { for: n(lg.goals.for.total[k]), against: n(lg.goals.against.total[k]) },
    });
    const row = { team: { id: t.id, name: t.name }, home: split("home"), away: split("away"), all: split("total"), form: String(lg.form || "").toUpperCase().replace(/[^WDL]/g, "").slice(-5) };
    if (row.all.played >= 1) out.push(row);
  }
  return out;
}
