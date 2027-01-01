// The markets the Games list can be sorted by, and what each one shows for a stored prediction. Pure functions.
// Numbers come from the server: markets and extra from the stored score grid, corners and cards from past match
// statistics (tallies.js). Nothing is made up: a match without them says so.
import { fitsScore } from "./metrics.js";

export const MARKETS = [
  { id: "1x2", label: "1X2" },
  { id: "ou25", label: "Over/Under 2.5" },
  { id: "ht", label: "Half time" },
  { id: "htft", label: "HT/FT" },
  { id: "btts", label: "BTTS" },
  { id: "dc", label: "Double chance" },
  { id: "hcp", label: "Handicap" },
  { id: "corners", label: "Corners", none: "Corner picks show on matches with enough past statistics." },
  { id: "cards", label: "Cards", none: "Card picks show on matches with enough past statistics." },
];

const pct = (v) => Math.round(v * 100);
const sign = (h, a) => (h > a ? "1" : h < a ? "2" : "X");

// { options: [{ key, label, prob }], pick, line? } with prob in percent, or null when there is nothing to show.
export function marketView(prediction, market) {
  const m = prediction?.markets, x = prediction?.extra;
  const done = (entries, extra) => {
    if (entries.some(([, , p]) => !Number.isFinite(p))) return null;
    const options = entries.map(([key, label, p]) => ({ key, label, prob: p }));
    // The likeliest option among those the predicted score allows.
    const allowed = options.filter((o) => fitsScore(market, o.key, prediction.likelyScore, extra?.line));
    return { options, pick: (allowed.length ? allowed : options).reduce((best, o) => (o.prob > best.prob ? o : best)).key, ...extra };
  };
  if (market === "ou25") {
    const over = Number.isFinite(m?.over25) ? pct(m.over25) : prediction?.over25;
    return done([["over", "Over", over], ["under", "Under", 100 - over]]);
  }
  if (market === "btts") {
    const yes = Number.isFinite(m?.btts) ? pct(m.btts) : prediction?.btts;
    return done([["yes", "Yes", yes], ["no", "No", 100 - yes]]);
  }
  if (market === "corners" || market === "cards") {
    const t = prediction?.[market];
    return t ? done([["over", `Over ${t.total}`, t.over], ["under", `Under ${t.total}`, 100 - t.over]]) : null;
  }
  if (market === "dc") return m ? done([["1X", "1X", pct(m.dc1x)], ["12", "12", pct(m.dc12)], ["X2", "X2", pct(m.dcx2)]]) : null;
  if (market === "ht") return x?.ht ? done(["1", "X", "2"].map((k) => [k, k, x.ht[k]])) : null;
  if (market === "htft") {
    if (!x?.htft) return null;
    // the three likeliest of the nine
    const top = Object.entries(x.htft).sort((a, b) => b[1] - a[1]).slice(0, 3);
    return done(top.map(([k, p]) => [k, k, p]));
  }
  if (market === "hcp") return x?.handicap ? done(["1", "X", "2"].map((k) => [k, k, x.handicap[k]]), { line: x.handicap.line }) : null;
  return null;
}

// Did this option come in? true / false, or null while it can't be known. 90-minute score.
export function marketHit(market, key, fx, line) {
  const ft = fx?.score?.fulltime, ht = fx?.score?.halftime;
  const h = ft?.home ?? fx?.goals?.home, a = ft?.away ?? fx?.goals?.away;
  const half = Number.isFinite(ht?.home) && Number.isFinite(ht?.away) ? sign(ht.home, ht.away) : null;
  if (market === "ht") return half ? half === key : null;
  if (!Number.isFinite(h) || !Number.isFinite(a)) return null;
  if (market === "ou25") return (h + a > 2) === (key === "over");
  if (market === "btts") return (h > 0 && a > 0) === (key === "yes");
  if (market === "dc") return key.includes(sign(h, a));
  if (market === "htft") return half ? key === half + "/" + sign(h, a) : null;
  if (market === "hcp") return sign(h + line, a) === key;
  return null;
}
