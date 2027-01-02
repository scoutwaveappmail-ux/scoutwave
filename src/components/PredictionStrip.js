// The prediction inside a match row: the tip in words with its chance, then the predicted score, or once the match
// is over, whether the tip was right. For someone who hasn't unlocked it, a quiet lock with how
// sure the model is (never the pick or any number). Built from what the server has stored: nothing here asks the
// football data service for anything.
import { h, text } from "../utils/h.js";
import { predictionChips } from "./Skeleton.js";
import { isFinished } from "../utils/fixtures.js";
import { marksFor } from "../predictions/metrics.js";
import { MARKETS, marketView, marketHit } from "../predictions/markets.js";

const LEVEL = { high: 3, medium: 2, low: 1 };
const WORD = { high: "high", medium: "medium", low: "low" };

// Who won over 90 minutes (what predictions are graded on), or null while it isn't known.
export function outcomeOf(fx) {
  const ft = fx?.score?.fulltime;
  const home = Number.isFinite(ft?.home) ? ft.home : fx?.goals?.home, away = Number.isFinite(ft?.away) ? ft.away : fx?.goals?.away;
  if (!Number.isFinite(home) || !Number.isFinite(away)) return null;
  return home > away ? "home" : home < away ? "away" : "draw";
}

export function marksOf(prediction, fx) {
  if (!isFinished(fx?.fixture?.status?.short)) return [];
  const ft = fx?.score?.fulltime;
  return marksFor(prediction, ft?.home ?? fx?.goals?.home, ft?.away ?? fx?.goals?.away);
}
export const markChips = (marks) => marks.map((m) => h("span", { className: "ps-mark " + (m.hit ? "hit" : "miss") }, [text("span", {}, (m.hit ? "\u2713 " : "\u2717 ") + m.label)]));

// One sentence for screen readers (the row is a single button, so the strip itself is hidden from them).
export function predictionSummary(prediction, fx, market = "1x2") {
  if (!prediction) return "";
  if (market !== "1x2" && !prediction.locked) return marketSummary(prediction, fx, market);
  if (prediction.locked) return "Premium prediction" + (WORD[prediction.confidence] ? `, ${WORD[prediction.confidence]} confidence` : "");
  const home = fx?.teams?.home?.name || "Home", away = fx?.teams?.away?.name || "Away";
  const who = prediction.pick === "draw" ? "a draw" : prediction.pick === "home" ? home : away;
  const chance = prediction.probs?.[prediction.pick];
  const actual = isFinished(fx?.fixture?.status?.short) ? outcomeOf(fx) : null;
  return `Prediction: ${who}${chance != null ? `, ${chance} percent` : ""}${actual ? (actual === prediction.pick ? ", correct" : ", missed") : ""}`;
}

const nameOf = (id) => MARKETS.find((m) => m.id === id);
const verdictOf = (market, view, fx) => (view && isFinished(fx?.fixture?.status?.short) ? marketHit(market, view.pick, fx, view.line) : null);

function marketSummary(prediction, fx, market) {
  const { label, none } = nameOf(market), view = marketView(prediction, market), s = prediction.likelyScore;
  const score = Number.isFinite(s?.home) ? `, likely score ${s.home} ${s.away}` : "";
  if (!view) return (none || `${label} is not ready for this match.`) + score;
  const best = view.options.find((o) => o.key === view.pick), hit = verdictOf(market, view, fx);
  return `${label}${view.line ? ` ${view.line > 0 ? "+" : ""}${view.line}` : ""}: ${best.label}, ${best.prob} percent${hit === null ? "" : hit ? ", correct" : ", missed"}${score}`;
}

// One plain line: what is tipped and how likely, then the predicted score and, after the match, whether it came in.
function tipText(prediction, fx, market, view) {
  const home = fx?.teams?.home?.name || "Home", away = fx?.teams?.away?.name || "Away";
  const side = (k) => (k === "1" ? home : k === "2" ? away : "Draw");
  if (market === "1x2") return prediction.pick === "draw" ? "Draw" : (prediction.pick === "home" ? home : away) + " to win";
  const k = view.pick;
  if (market === "ou25") return (k === "over" ? "Over" : "Under") + " 2.5 goals";
  if (market === "corners" || market === "cards") return view.options.find((o) => o.key === k).label + " " + market;
  if (market === "btts") return k === "yes" ? "Both teams to score" : "Not both teams to score";
  if (market === "ht") return k === "X" ? "Level at half time" : side(k) + " ahead at half time";
  if (market === "htft") { const [half, full] = k.split("/"); return "Half time " + side(half) + ", full time " + side(full); }
  if (market === "dc") return k === "12" ? "Either team to win" : side(k === "1X" ? "1" : "2") + " or draw";
  const line = (view.line > 0 ? "+" : "\u2212") + Math.abs(view.line);
  return (k === "X" ? "Draw" : side(k) + " to win") + " with " + line + " handicap";
}

const scoreTag = (score) => (score && Number.isFinite(score.home) ? h("span", { className: "ps-score" }, [text("small", {}, "Predicted"), text("b", {}, score.home + "\u2013" + score.away)]) : null);
const resultTag = (hit) => (hit === null ? null : h("span", { className: "ps-result " + (hit ? "hit" : "miss") }, [h("i", { "data-lucide": hit ? "circle-check" : "x", style: { width: "14px", height: "14px" } }), text("span", {}, hit ? "Correct" : "Missed")]));

const line = (tip, prob, score, hit) => h("div", { className: "pred-strip", "aria-hidden": "true" }, [
  h("span", { className: "ps-tip" }, [text("span", {}, tip), prob == null ? null : text("b", {}, prob + "%")]),
  // A finished match shows how the tip did; one still to be decided shows the predicted score.
  hit === null ? scoreTag(score) : resultTag(hit),
]);

// Any market other than 1X2.
function marketStrip(prediction, fx, market) {
  const view = marketView(prediction, market);
  if (!view && !nameOf(market).none) return h("div", { className: "pred-strip", "aria-hidden": "true" }, predictionChips());
  if (!view) return line("No " + nameOf(market).label.toLowerCase() + " tip yet", null, prediction.likelyScore, null);
  return line(tipText(prediction, fx, market, view), view.options.find((o) => o.key === view.pick).prob, prediction.likelyScore, verdictOf(market, view, fx));
}

const meter = (level) => h("span", { className: "pred-meter pred-conf-" + level, "aria-hidden": "true" }, [1, 2, 3].map((n) => h("i", { className: n <= LEVEL[level] ? "on" : "" })));

export function PredictionStrip(prediction, fx, market = "1x2") {
  if (!prediction) return null;
  if (prediction.locked) {
    return h("div", { className: "pred-strip is-locked", "aria-hidden": "true" }, [
      h("span", { className: "ps-lock" }, [h("i", { "data-lucide": "lock", style: { width: "12px", height: "12px" } }), text("span", {}, "Premium pick")]),
      LEVEL[prediction.confidence] ? meter(prediction.confidence) : null,
    ]);
  }
  if (market !== "1x2") return marketStrip(prediction, fx, market);
  const probs = prediction.probs;
  if (!probs || !prediction.pick) return null;
  const actual = isFinished(fx?.fixture?.status?.short) ? outcomeOf(fx) : null;
  return line(tipText(prediction, fx, "1x2"), probs[prediction.pick], prediction.likelyScore, actual ? actual === prediction.pick : null);
}
