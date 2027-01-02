// The matches Scoutwave has predicted, with everything needed to show them: GET /api/predicted?days=3
// Read straight from the predictions table, so listing the predicted matches (the VIP tab, the Slip Generator) needs no
// call to the football data service at all. Who may see a pick is decided exactly as in /api/predictions: a person with
// Premium (or who unlocked that match) gets the prediction; everyone else gets the match and a teaser, never the pick.
import { HttpError, readConfig, sb } from "../api/_admin.js";
import { confidenceFor } from "../src/predictions/level.js";
import { isBackupId, withCrests } from "../api/_crests.js";
import { ALL_NAMES, AI_MODEL } from "../api/_models.js";
import { matchBackup } from "../api/_jobs/grade.js";
import { q } from "../api/_query.js";
import { selectTips } from "../src/predictions/select.js";
import { entitlementCheck, firstRows, playedIds, shownPrediction } from "./predictions.js";

const START_BUFFER_MS = 5 * 60000; // a match about to start is no longer offered
const MAX_DAYS = 7, DEFAULT_DAYS = 3;
const CREST = "https://media.api-sports.io/football/";

// API-Football's image address only works for its own ids; a backup provider's logo is filled in by withCrests().
const crestUrl = (kind, id) => (id && !isBackupId(id) ? CREST + kind + "/" + id + ".png" : "");
// A plain http address is asked for over https, so it is not thrown away.
const secure = (url) => String(url || "").replace(/^http:\/\//i, "https://");
const logoOf = (r, kind, id, side) => crestUrl(kind, id) || (/^https:\/\//.test(secure(r.prediction?.logos?.[side])) ? secure(r.prediction.logos[side]) : "");

// A match has one row per model and only some of them keep logos. The row that is shown takes any it is missing
// from the others for the same fixture.
export function shareLogos(rows, found) {
  const kept = new Map();
  for (const r of found) {
    const logos = kept.get(Number(r.fixture_id)) || {};
    for (const [side, url] of Object.entries(r.prediction?.logos || {})) if (url && !logos[side]) logos[side] = url;
    kept.set(Number(r.fixture_id), logos);
  }
  return rows.map((r) => {
    const logos = { ...kept.get(Number(r.fixture_id)) };
    for (const [side, url] of Object.entries(r.prediction?.logos || {})) if (url) logos[side] = url;
    return { ...r, prediction: { ...r.prediction, logos } };
  });
}

export const asMatch = (r, shown, locked) => ({
  id: Number(r.fixture_id),
  kickoff: new Date(r.kickoff).toISOString(),
  league: { id: r.league_id, name: r.league_name || "", logo: logoOf(r, "leagues", r.league_id, "league") },
  home: { id: r.home_id, name: r.home_name || "", logo: logoOf(r, "teams", r.home_id, "home") },
  away: { id: r.away_id, name: r.away_name || "", logo: logoOf(r, "teams", r.away_id, "away") },
  ...(locked ? { locked } : { prediction: shown }),
});

// A match kept from a backup source may also be stored under API-Football's ids. Its logos are borrowed from that copy.
export function borrowLogos(rows, found) {
  const real = found.filter((r) => r.home_id && r.away_id && !isBackupId(r.home_id) && !isBackupId(r.away_id));
  const asFixture = (r) => ({ fixture: { id: r.fixture_id, date: r.kickoff }, teams: { home: { name: r.home_name }, away: { name: r.away_name } } });
  const fixtures = real.map(asFixture);
  return rows.map((r) => {
    if (!isBackupId(r.home_id) && !isBackupId(r.away_id)) return r;
    const at = fixtures.findIndex((fx) => matchBackup(r, [fx]));
    if (at < 0) return r;
    const twin = real[at];
    const logos = { league: crestUrl("leagues", twin.league_id), home: crestUrl("teams", twin.home_id), away: crestUrl("teams", twin.away_id) };
    const own = r.prediction?.logos || {};
    return { ...r, prediction: { ...r.prediction, logos: { league: logos.league || own.league, home: logos.home || own.home, away: logos.away || own.away } } };
  });
}

// withCrests() works on fixtures ({ league, teams }), so the matches are handed to it in that shape.
export async function crested(matches) {
  const filled = await withCrests(matches.map((m) => ({ league: m.league, teams: { home: m.home, away: m.away } })));
  return matches.map((m, i) => ({ ...m, league: filled[i].league, home: filled[i].teams.home, away: filled[i].teams.away }));
}

// A "Correct score" tip must name the same score the card shows.
export function withTip(shown, tip) {
  const s = shown.likelyScore;
  return { ...shown, tip: tip && !(tip.tier === "score" && tip.market !== `${s?.home}-${s?.away}`) ? tip : null };
}

// Two providers give one match two ids. Where DeepSeek has a row, drop the other provider's copy.
export function onePerMatch(rows) {
  const ai = rows.filter((r) => r.model === AI_MODEL).map((r) => ({ fixture: { date: r.kickoff }, teams: { home: { name: r.home_name }, away: { name: r.away_name } } }));
  return rows.filter((r) => r.model === AI_MODEL || !matchBackup(r, ai));
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const asked = parseInt(String(req.query?.days ?? DEFAULT_DAYS), 10);
  const days = Math.max(1, Math.min(MAX_DAYS, Number.isInteger(asked) ? asked : DEFAULT_DAYS));
  try {
    const enforce = (await readConfig({ fresh: true })).flags.serverEntitlements === true;
    const mayView = await entitlementCheck(req, enforce);
    const now = Date.now();
    const past = String(req.query?.past || "") === "1"; // also matches from the last two days, started or graded
    let path = `/rest/v1/predictions?model=in.(${q.words(ALL_NAMES)})&kickoff=gte.${q.iso(past ? now - 2 * 86400000 : now + START_BUFFER_MS)}&kickoff=lt.${q.iso(now + days * 86400000)}&status=eq.pending&select=fixture_id,model,made_at,kickoff,status,league_id,league_name,home_id,home_name,away_id,away_name,prediction,note,matrix&order=kickoff.asc,fixture_id.asc,model.asc`;
    if (past) path = path.replace("status=eq.pending", "status=in.(pending,graded)");
    // Each match has a row per model, so one page is not enough for a busy week.
    const found = [];
    for (let offset = 0; offset < 10000; offset += 1000) {
      const page = (await sb(`${path}&limit=1000&offset=${offset}`)) || [];
      found.push(...page);
      if (page.length < 1000) break;
    }
    const rows = borrowLogos(shareLogos(onePerMatch(firstRows(found)), found), found);
    const played = playedIds(found);
    const order = new Map([...rows].sort((a, b) => (b.prediction?.pickProb ?? 0) - (a.prediction?.pickProb ?? 0)).map((r, i) => [Number(r.fixture_id), i]));
    // Top picks: the filter runs per UTC day, over upcoming matches only.
    const days_ = new Map();
    for (const r of rows) if (new Date(r.kickoff) > now) { const d = new Date(r.kickoff).toISOString().slice(0, 10); days_.set(d, [...(days_.get(d) || []), r]); }
    const tips = new Map([...days_.values()].flatMap((list) => selectTips(list)).map(({ fixtureId, ...tip }) => [Number(fixtureId), tip]));
    const matches = rows.sort((a, b) => new Date(a.kickoff) - new Date(b.kickoff)).map((r) => {
      const id = Number(r.fixture_id);
      const match = mayView(id) || played.has(id) ? asMatch(r, withTip(shownPrediction(r, order.get(id)), tips.get(id))) : asMatch(r, null, { confidence: confidenceFor(r.prediction), order: order.get(id) });
      return match;
    });
    if (enforce) { res.setHeader("Cache-Control", "private, no-store"); res.setHeader("Vary", "Authorization"); }
    else { res.setHeader("Vercel-CDN-Cache-Control", "max-age=60, stale-while-revalidate=300"); res.setHeader("Cache-Control", "public, max-age=0, must-revalidate"); }
    return res.status(200).json({ matches: await crested(matches), enforced: enforce, days });
  } catch (error) {
    if (error instanceof HttpError) return res.status(error.status === 503 ? 503 : 502).json({ error: "Predictions are unavailable right now." });
    console.error("predicted failed:", error?.message || error);
    return res.status(500).json({ error: "Something went wrong." });
  }
}
