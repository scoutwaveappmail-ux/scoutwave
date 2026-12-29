// Keeps an eye on the matches the person cares about while the app is open, wherever they are in it:
//   - starred matches and the supporter's club get goal and full-time banners (through liveAlerts.observeFixtures)
//   - followed players get goal, assist and card banners
// It asks the football service only when something can have changed (a match is live or about to start, or a few
// minutes have passed), shares the app's response cache with the Games list, and stops completely when there is
// nothing to watch. Loaded after the first screen is up, never at startup.
import { store } from "./store.js";
import { getFixturesByIds, getFixturesByDate, getFixtureEvents } from "./api/footballApi.js";
import { showToast } from "./toast.js";
import { observeFixtures } from "./liveAlerts.js";
import { isLive, localDateISO } from "./utils/fixtures.js";
import { pollMs } from "./perf.js";

const SOON_MS = 15 * 60 * 1000, IDLE_MS = 5 * 60 * 1000, MAX_IDS = 40;

// Is it worth asking the football service now? Pure, so it can be tested.
export function pollDue(known, now, lastFetch) {
  if (!lastFetch) return true;
  for (const fx of known.values()) {
    const st = fx?.fixture?.status?.short;
    if (isLive(st)) return true;
    if (st === "NS" || st === "TBD") { const t = Date.parse(fx.fixture?.date); if (Number.isFinite(t) && t - now < SOON_MS) return true; }
  }
  return now - lastFetch >= IDLE_MS;
}

const known = new Map();
let timer = null, lastFetch = 0, busy = false, watchKey = "";

const wanted = (state) => {
  const prefs = state.notificationPrefs || {};
  const ids = (state.favorites?.match || []).slice(-MAX_IDS);
  const club = null;
  const players = prefs.players !== false && (state.favorites?.player || []).length > 0;
  return { ids, club, players };
};

// Followed players: goals, assists and cards in their club's live match, as a banner while the app is open (the push
// service covers a closed app). The first look at a match only records what already happened.
const eventsSeen = new Map(); // fixtureId -> Set of event keys
async function followedPass(rows, fp, ids) {
  for (const fx of rows.filter((r) => isLive(r.fixture?.status?.short)).slice(0, 4)) {
    const events = await getFixtureEvents(fx.fixture.id).catch(() => null);
    if (!Array.isArray(events)) continue;
    const alerts = fp.followedAlerts(events, ids);
    const seenKeys = eventsSeen.get(fx.fixture.id);
    eventsSeen.set(fx.fixture.id, new Set(alerts.map((a) => a.key)));
    if (seenKeys) for (const a of alerts) if (!seenKeys.has(a.key)) showToast(fp.alertText(a), a.kind === "red" ? "error" : "success", 4500);
  }
}

async function fetchOnce() {
  const state = store.getState();
  const { ids, club, players } = wanted(state);
  const fp = players ? await import("./followedPlayers.js") : null;
  const followed = fp ? fp.playerTeams(state.favorites.player) : {};
  const teams = new Set([club?.teamId, ...Object.values(followed)].filter(Boolean));
  const rows = [];
  if (ids.length) rows.push(...(await getFixturesByIds(ids).catch(() => [])));
  const mine = [];
  if (teams.size) {
    const today = await getFixturesByDate(localDateISO(0)).catch(() => []);
    // Just after midnight, last night's late matches can still be playing.
    if (new Date().getHours() < 3) today.push(...(await getFixturesByDate(localDateISO(-1)).catch(() => [])).filter((fx) => isLive(fx.fixture?.status?.short)));
    mine.push(...today.filter((fx) => teams.has(fx.teams?.home?.id) || teams.has(fx.teams?.away?.id)));
    rows.push(...mine);
  }
  if (fp && Object.keys(followed).length) await followedPass(mine.filter((fx) => Object.values(followed).some((t) => t === fx.teams?.home?.id || t === fx.teams?.away?.id)), fp, Object.keys(followed));
  for (const fx of rows) if (fx?.fixture?.id) known.set(fx.fixture.id, fx);
  observeFixtures(rows); // goal and full-time banners: first sighting only records
  return rows;
}

async function tick(force = false) {
  if (busy || document.hidden) return;
  const { ids, club, players } = wanted(store.getState());
  if (!ids.length && !club && !players) return;
  if (!force && !pollDue(known, Date.now(), lastFetch)) return;
  busy = true;
  try { await fetchOnce(); lastFetch = Date.now(); } catch { /* the next tick tries again */ } finally { busy = false; }
}

function sync() {
  const state = store.getState();
  const { ids, club, players } = wanted(state);
  const key = ids.join(",") + "|" + (club?.id || "") + "|" + (players ? "+" + (state.favorites.player || []).join(",") : "");
  if (key === watchKey) return;
  watchKey = key;
  known.clear(); // an un-starred live match must not keep the polling going
  if (!ids.length && !club && !players) { window.clearInterval(timer); timer = null; return; }
  if (!timer) timer = window.setInterval(() => tick(false), pollMs(45_000));
  tick(true);
}

export function initLiveWatch() {
  store.subscribe(sync);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) tick(false); });
  sync();
}
