// Outside half-time and HT/FT tips: reading, matching to our fixtures and combining. Pure functions, no requests.
// Nothing here changes a Scoutwave prediction. Only enter figures you are allowed to use.
//
// One tip per line:  source,date,home,away,htPick,ht1,htX,ht2,htftPick
//   date YYYY-MM-DD (UTC) or a full ISO kick-off; picks 1/X/2 and e.g. X/1; the three percentages and any pick may be empty.
import { sameTeam, sameMatch } from "./sameMatch.js";

const KEYS = ["1", "X", "2"];
const PICK = /^[12X]$/, COMBO = /^[12X]\/[12X]$/;

export function parseTips(text, { max = 300 } = {}) {
  const tips = [], problems = [];
  String(text || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, max).forEach((line, i) => {
    if (/^source\b/i.test(line)) return; // header row
    const [source, date, home, away, htPick = "", p1 = "", px = "", p2 = "", htftPick = ""] = line.split(",").map((x) => x.trim());
    const bad = (why) => problems.push(`Line ${i + 1}: ${why}`);
    const name = String(source || "").toLowerCase();
    if (!/^[a-z0-9_-]{2,30}$/.test(name)) return bad("bad source name");
    if (!/^\d{4}-\d{2}-\d{2}/.test(date || "") || !Number.isFinite(Date.parse(date)) || !home || !away) return bad("expected source,date,home,away,...");
    const markets = {};
    const pick = htPick.toUpperCase(), combo = htftPick.toUpperCase();
    if (pick) { if (!PICK.test(pick)) return bad("half-time pick must be 1, X or 2"); markets.htPick = pick; }
    if (combo) { if (!COMBO.test(combo)) return bad("HT/FT pick must look like X/1"); markets.htftPick = combo; }
    if (p1 || px || p2) {
      const v = [p1, px, p2].map((x) => (x === "" ? NaN : Number(x))), total = v[0] + v[1] + v[2];
      if (!v.every((x) => x >= 0) || !(total >= 95 && total <= 105)) return bad("the three percentages must add up to about 100");
      markets.ht = Object.fromEntries(KEYS.map((k, n) => [k, v[n] / total]));
    }
    if (!Object.keys(markets).length) return bad("no half-time or HT/FT figure");
    tips.push({ source: name, date, home, away, markets });
  });
  return { tips, problems };
}

// stored: prediction rows { fixture_id, kickoff, home_name, away_name }. A tip is used only when exactly one match fits.
export function matchTips(tips, stored) {
  const unique = [...new Map(stored.map((r) => [Number(r.fixture_id), r])).values()];
  const list = unique.map((r) => ({ id: Number(r.fixture_id), kickoff: r.kickoff, home: { name: r.home_name }, away: { name: r.away_name } }));
  const matched = [], unmatched = [];
  for (const tip of tips) {
    let hit = null;
    if (tip.date.length > 10) hit = sameMatch({ fixture: { date: tip.date }, teams: { home: { name: tip.home }, away: { name: tip.away } } }, list);
    else {
      const hits = list.filter((m) => new Date(m.kickoff).toISOString().slice(0, 10) === tip.date && sameTeam(tip.home, m.home.name) && sameTeam(tip.away, m.away.name));
      hit = hits.length === 1 ? hits[0] : null;
    }
    if (hit) matched.push({ tip, fixture_id: hit.id, kickoff: hit.kickoff });
    else unmatched.push(`No single tracked match for ${tip.home} v ${tip.away} on ${tip.date}`);
  }
  return { matched, unmatched };
}

// entries: each source's markets for one match. market: "ht" | "htft".
// votes/agreement come from picks; probs is the plain average of the sources that gave percentages (ht only).
export function consensus(entries, market = "ht") {
  const picks = entries.map((e) => e?.[`${market}Pick`]).filter(Boolean);
  const withProbs = entries.map((e) => e?.[market]).filter(Boolean);
  if (!picks.length && !withProbs.length) return null;
  const probs = withProbs.length ? Object.fromEntries(Object.keys(withProbs[0]).map((k) => [k, withProbs.reduce((s, p) => s + p[k], 0) / withProbs.length])) : null;
  const count = picks.reduce((m, p) => m.set(p, (m.get(p) || 0) + 1), new Map());
  const ranked = [...count].sort((a, b) => b[1] - a[1]);
  const clear = ranked.length && (ranked.length === 1 || ranked[0][1] > ranked[1][1]);
  return { votes: picks.length, pick: clear ? ranked[0][0] : null, agreement: picks.length ? ranked[0][1] / picks.length : null, probs, withProbs: withProbs.length };
}

// Mixes our chances (fractions) with a consensus. Not used by the app: switch it on only after it wins a back-test.
export function blend(ours, theirs, weight = 0.2) {
  if (!theirs) return ours;
  const w = Math.max(0, Math.min(1, weight));
  return Object.fromEntries(Object.keys(ours).map((k) => [k, (1 - w) * ours[k] + w * (theirs[k] ?? ours[k])]));
}
