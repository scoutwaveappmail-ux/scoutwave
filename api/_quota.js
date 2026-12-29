// The last "requests left" figure each provider reported, kept in api_cache (migration 009) for the admin.
// Best effort: it never breaks or noticeably slows a real request.
import { env, sb } from "./_admin.js";
import { q } from "./_query.js";

const written = new Map(); // one write per provider per minute per instance (always when it is nearly used up)
const num = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

// Before a request: is there one left to spend? Uses the provider's last figure (shared through api_cache) and counts
// this request against it. After an hour the figure is stale (the allowance may have reset), so it asks again.
const FRESH_MS = 60 * 60_000;
const known = new Map(); // provider -> { left, at, read }
export async function takeQuota(provider, floor = 0) {
  if (!env("SUPABASE_SERVICE_ROLE_KEY")) return true;
  if (!known.has(provider) || Date.now() - known.get(provider).read > 60_000) {
    const rows = await Promise.race([
      sb(`/rest/v1/api_cache?key=eq.${q.text("quota:" + provider)}&select=data,fetched_at&limit=1`).catch(() => null),
      new Promise((resolve) => setTimeout(resolve, 800, null)),
    ]);
    const row = Array.isArray(rows) ? rows[0] : null;
    known.set(provider, { left: num(row?.data?.remaining), at: row ? Date.parse(row.fetched_at) : 0, until: num(row?.data?.until), read: Date.now() });
  }
  const state = known.get(provider);
  if (state.left === null || Date.now() - state.at > FRESH_MS || (state.until && Date.now() >= state.until)) return true; // nothing reported: the provider's own refusal is the limit
  if (state.left <= floor) return false;
  state.left--; // no await between the check and this, so calls side by side cannot overshoot
  return true;
}

// `reset` is the provider's own reset header (Unix seconds or ms): the figure stops counting once that has passed.
export async function noteQuota(provider, remaining, limit = null, reset = null) {
  const left = num(remaining);
  const n = num(reset), until = n > 1e11 ? n : n > 1e9 ? n * 1000 : null;
  if (left === null || !env("SUPABASE_SERVICE_ROLE_KEY")) return;
  const seen = known.get(provider);
  known.set(provider, { left: seen && seen.left !== null && Date.now() - seen.at < 60_000 ? Math.min(seen.left, left) : left, at: Date.now(), until, read: Date.now() });
  if (left > 5 && Date.now() - (written.get(provider) || 0) < 60_000) return;
  written.set(provider, Date.now());
  try {
    await Promise.race([
      sb("/rest/v1/api_cache?on_conflict=key", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: [{ key: "quota:" + provider, data: { remaining: left, limit: num(limit), until }, fetched_at: new Date().toISOString() }] }),
      new Promise((resolve) => setTimeout(resolve, 800)),
    ]);
  } catch { /* optional */ }
}

export async function readQuotas(football) {
  const rows = await sb("/rest/v1/api_cache?key=like.quota:*&select=key,data,fetched_at").catch(() => null);
  const seen = new Map((Array.isArray(rows) ? rows : []).map((r) => [r.key.slice(6), r]));
  const list = [["news", "News (TheNewsAPI)", "NEWS_ACCESS"], ["goal", "GOAL API", "GOAL_API_KEY"], ["kickoff", "KickoffAPI", "KICKOFF_API_KEY"], ["highlightly", "Highlightly", "HIGHLIGHTLY_API_KEY"]].map(([id, name, key]) => {
    const row = seen.get(id);
    return { name, configured: !!env(key), remaining: row?.data?.remaining ?? null, limit: row?.data?.limit ?? null, at: row?.fetched_at || null };
  });
  const known = football?.ok && football.limit != null && football.used != null;
  return [{ name: "API-Football", configured: football?.configured !== false, remaining: known ? Math.max(0, football.limit - football.used) : null, limit: known ? football.limit : null, at: known ? new Date().toISOString() : null }, ...list];
}

// Requests left across the football APIs (news is not one). A source counts only if it is set up, switched on and has
// reported in the last 24 hours; the others are listed with the reason, so the total is never padded with guesses.
export function footballLeft(quotas, providers = {}, now = Date.now()) {
  const ids = { "API-Football": "apifootball", "GOAL API": "goal", KickoffAPI: "kickoff", Highlightly: "highlightly" };
  const sources = quotas.filter((x) => Object.hasOwn(ids, x.name)).map((x) => {
    const note = !x.configured ? "Not set up" : providers[ids[x.name]] === false ? "Switched off" : x.remaining == null ? "Not reported yet" : now - Date.parse(x.at) > 86400_000 ? "No report in 24 hours" : "";
    return { name: x.name, remaining: note ? null : Math.max(0, Number(x.remaining)), at: x.at, note };
  });
  const counted = sources.filter((x) => !x.note);
  return { total: counted.length ? counted.reduce((sum, x) => sum + x.remaining, 0) : null, counted: counted.length, sources };
}
