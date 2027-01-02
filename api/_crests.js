// The backup sources often send a generic shield, or no logo at all. Every time API-Football answers a fixtures
// request, its real team and league logos are remembered by name (one row in api_cache, plus memory), and
// backup answers are given those logos. Names must match exactly (ignoring accents, "FC" and punctuation), so a
// club never gets another club's crest. Best effort: without the database it only remembers in memory.
import { env, sb } from "./_admin.js";
import { q } from "./_query.js";
import { GOAL_ID_BASE } from "./_goalMap.js";

const ROW = "crests:v1";
const MAX = 4000;
const RELOAD_MS = 10 * 60_000;
const known = new Map();
let loadedAt = 0;

const plain = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\b(fc|cf|afc|sc|club)\b/g, "").replace(/[^a-z0-9]/g, "");
const teamKey = (team, country) => (plain(team?.name) ? "t:" + plain(country) + ":" + plain(team.name) : null);
const leagueKey = (league) => (plain(league?.name) ? "l:" + plain(league?.country) + ":" + plain(league.name) : null);
const quickly = (promise) => Promise.race([promise.catch(() => null), new Promise((done) => setTimeout(done, 1500, null))]);
const database = () => !!env("SUPABASE_SERVICE_ROLE_KEY");

async function load() {
  if (!database() || Date.now() - loadedAt < RELOAD_MS) return true;
  const rows = await quickly(sb(`/rest/v1/api_cache?key=eq.${q.text(ROW)}&select=data`));
  if (!Array.isArray(rows)) return false;
  loadedAt = Date.now();
  for (const [key, logo] of Object.entries(rows[0]?.data || {})) if (!known.has(key)) known.set(key, logo);
  return true;
}

export async function rememberCrests(rows) {
  if (!Array.isArray(rows)) return;
  const loaded = await load();
  let added = 0;
  const keep = (key, logo) => {
    if (!key || !/^https:\/\/media\.api-sports\.io\//.test(logo || "") || known.get(key) === logo || (known.size >= MAX && !known.has(key))) return;
    known.set(key, logo); added++;
  };
  for (const fx of rows) {
    keep(leagueKey(fx?.league), fx?.league?.logo);
    for (const side of ["home", "away"]) keep(teamKey(fx?.teams?.[side], fx?.league?.country), fx?.teams?.[side]?.logo);
  }
  if (added && loaded) await save();
}

async function save() {
  if (!database()) return;
  await quickly(sb("/rest/v1/api_cache?on_conflict=key", {
    method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: [{ key: ROW, data: Object.fromEntries(known), fetched_at: new Date().toISOString() }],
  }));
}

// The backup providers number teams their own way, so their logos are remembered by that id. Without this, a stored
// prediction (which keeps ids and names, no logos) has nothing to show for them.
export const isBackupId = (id) => Number(id) >= GOAL_ID_BASE;

export async function rememberBackupCrests(rows) {
  if (!Array.isArray(rows) || !rows.length) return;
  const loaded = await load();
  let added = 0;
  for (const fx of rows) {
    for (const item of [fx?.league, fx?.teams?.home, fx?.teams?.away]) {
      const key = "i:" + item?.id, logo = String(item?.logo || "").replace(/^http:\/\//i, "https://");
      if (!isBackupId(item?.id) || !/^https:\/\//.test(logo || "") || known.get(key) === logo || (known.size >= MAX && !known.has(key))) continue;
      known.set(key, logo); added++;
    }
  }
  if (added && loaded) await save();
}

export async function withCrests(rows) {
  if (!Array.isArray(rows)) return rows;
  await load();
  // Stored predictions carry no country. Then the name alone is enough, but only if every country that has it agrees
  // on one logo; two different clubs with the same name keep what they had.
  const byName = new Map();
  for (const [key, logo] of known) {
    const [kind, , name] = key.split(":"), short = kind + "::" + name;
    byName.set(short, byName.has(short) && byName.get(short) !== logo ? null : logo);
  }
  const fill = (item, key) => {
    const logo = known.get(key) || (key && key.split(":")[1] === "" ? byName.get(key) : null) || (isBackupId(item?.id) ? known.get("i:" + item.id) : null);
    return item && logo ? { ...item, logo } : item;
  };
  return rows.map((fx) => (fx?.teams ? {
    ...fx,
    league: fill(fx.league, leagueKey(fx.league)),
    teams: { home: fill(fx.teams.home, teamKey(fx.teams.home, fx.league?.country)), away: fill(fx.teams.away, teamKey(fx.teams.away, fx.league?.country)) },
  } : fx));
}
