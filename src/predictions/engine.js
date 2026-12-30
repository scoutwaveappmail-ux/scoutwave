// Glue between the app and the predictions the server has stored. The scheduled job records each prediction in the
// database before kick-off (and grades it afterwards), and the app only reads those: it never asks the football data
// service for a table or a prediction, and never computes a pick on the phone. No third-party prediction service either.
import { store } from "../store.js";
import { getAccessToken } from "../api/supabase.js";
import { sameMatch } from "./sameMatch.js";

// Resolves to the stored prediction, a locked teaser { locked: true, confidence, order } for someone who may not see
// the pick, or null when none has been recorded for that match (yet). Lookups made in the same moment are sent as ONE
// request.
//
// When accounts are switched on (flag "serverEntitlements") the server decides who may see a pick: the answer is
// either the full prediction or the locked teaser, never the pick itself.
const serverCache = new Map(); // fixtureId -> { full } | { locked, at } | null
const LOCKED_REMEMBERED_MS = 30_000; // a lock may just be a hiccup (or a purchase); ask again soon
const NONE_REMEMBERED_MS = 5 * 60_000; // "no pick yet": the server may record one later
const askedAt = new Map(); // fixtureId -> when the server last answered for it
let queue = null;

// Unlocking a tip or becoming Premium changes the answers: forget the old ones.
if (typeof window !== "undefined") window.addEventListener("scoutwave:entitlements-changed", () => { serverCache.clear(); listed.clear(); recent = null; });

let lastUser = store.getState().authUser?.id || null;
store.subscribe((s) => { const now = s.authUser?.id || null; if (now !== lastUser) { lastUser = now; serverCache.clear(); recent = null; } }); // signing in or out changes who may see what

async function authHeader() {
  try { const token = await getAccessToken(); return token ? { Authorization: "Bearer " + token } : {}; } catch { return {}; }
}

function fromServer(id) {
  const have = serverCache.get(id);
  const stale = have ? have.locked && Date.now() - have.at > LOCKED_REMEMBERED_MS : Date.now() - (askedAt.get(id) || 0) > NONE_REMEMBERED_MS;
  if (serverCache.has(id) && !stale) return Promise.resolve(have);
  if (!queue) {
    const batch = { ids: new Set(), waiters: [] };
    queue = batch;
    window.setTimeout(async () => {
      queue = null;
      const all = [...batch.ids];
      const headers = { Accept: "application/json", ...(await authHeader()) };
      // The server answers at most 60 matches per request, so ask in chunks. (Matches past the first 60 used to be
      // remembered as "no pick" without ever being asked about.)
      for (let i = 0; i < all.length; i += 60) {
        const ids = all.slice(i, i + 60);
        let data = null;
        try {
          const res = await fetch("/api/predictions?fixtures=" + ids.join(","), { headers, cache: "no-store" });
          data = res.ok ? await res.json() : null;
        } catch { data = null; } // offline or no server tracking yet: shown as no prediction for now, asked again next time
        for (const fid of ids) {
          if (!data) continue; // not cached: try again next time
          askedAt.set(fid, Date.now());
          serverCache.set(fid, data.predictions?.[fid] ? { full: data.predictions[fid] } : data.locked?.[fid] ? { locked: data.locked[fid], at: Date.now() } : null);
        }
      }
      batch.waiters.forEach((w) => w());
    }, 25);
  }
  queue.ids.add(id);
  return new Promise((resolve) => queue.waiters.push(() => resolve(serverCache.get(id) ?? null)));
}

// The matches that have a stored prediction in the next few days, with their teams, league and kick-off, from our own
// server only (no call to the football data service). Resolves to [{ fx, prediction }] in kick-off order, where fx has
// the same shape as a football-service fixture and prediction is the full prediction or a locked teaser. Rejects when the
// server can't be reached, so the caller can say so instead of showing an empty list.
const listed = new Map(); // days -> { at, user, items }
const LIST_REMEMBERED_MS = 60_000;
export async function listPredicted(days = 3) {
  const user = store.getState().authUser?.id || null, have = listed.get(days);
  if (have && have.user === user && Date.now() - have.at < LIST_REMEMBERED_MS) return have.items;
  const res = await fetch("/api/predicted?days=" + days, { headers: { Accept: "application/json", ...(await authHeader()) }, cache: "no-store" }).catch(() => null);
  if (!res?.ok) throw new Error("Predictions are unavailable right now.");
  const data = await res.json();
  const items = (data.matches || []).map((m) => {
    const prediction = m.prediction ? { ...m.prediction, fixtureId: m.id } : { locked: true, fixtureId: m.id, ...m.locked };
    serverCache.set(m.id, m.prediction ? { full: prediction } : { locked: m.locked, at: Date.now() }); // so a match opened next is not asked for again
    return { fx: { fixture: { id: m.id, date: m.kickoff, status: { short: "NS" } }, league: m.league, teams: { home: m.home, away: m.away } }, prediction };
  });
  listed.set(days, { at: Date.now(), user, items });
  return items;
}

// Every stored prediction from the last two days on, for matches the app knows by another provider's id.
let recent = null; // { at, promise }
function recentPredictions() {
  if (recent && Date.now() - recent.at < LIST_REMEMBERED_MS) return recent.promise;
  const promise = authHeader()
    .then((auth) => fetch("/api/predicted?days=7&past=1", { headers: { Accept: "application/json", ...auth }, cache: "no-store" }))
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => data?.matches || [])
    .catch(() => { recent = null; return []; });
  recent = { at: Date.now(), promise };
  return promise;
}

async function byTeams(fx) {
  if (!fx.teams?.home?.name) return null;
  const found = sameMatch(fx, await recentPredictions());
  if (!found) return null;
  // fixtureId stays the stored one, so unlocking the pick unlocks what the server holds.
  return found.prediction ? { ...found.prediction, fixtureId: found.id } : { locked: true, fixtureId: found.id, ...found.locked };
}

export function predictFixture(fx) {
  const id = fx?.fixture?.id;
  if (!id) return Promise.resolve(null);
  return fromServer(id).then((got) => {
    if (got?.full) return got.full;
    if (got?.locked) return { locked: true, fixtureId: id, ...got.locked };
    return byTeams(fx); // recorded under another id, or not at all (nothing is computed here)
  });
}

// Public tracked accuracy from the server (null until enough matches are graded).
export function serverAccuracy() {
  return fetch("/api/accuracy", { headers: { Accept: "application/json" } })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => (data?.ready ? data : null))
    .catch(() => null);
}

export const pickLabel = (prediction, fx) =>
  prediction.pick === "draw" ? "Draw" : (prediction.pick === "home" ? fx.teams?.home?.name : fx.teams?.away?.name) || (prediction.pick === "home" ? "Home win" : "Away win");
