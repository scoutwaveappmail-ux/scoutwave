// The prediction inside a match row: the three outcomes with their chances (the pick filled in), the likely score,
// and, once the match is over, whether the pick was right. For someone who hasn't unlocked it, a quiet lock with how
// sure the model is (never the pick or any number). Built from what the server has stored: nothing here asks the
// football data service for anything.
import { h, text } from "../utils/h.js";
import { isFinished } from "../utils/fixtures.js";
import { marksFor } from "../predictions/metrics.js";
import { MARKETS, marketView, marketHit } from "../predictions/markets.js";

const OUTCOMES = [["home", "1"], ["draw", "X"], ["away", "2"]];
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
  return `Prediction: ${who}${chance != null ? `, ${chance} percent` : ""}${actual ? (actual === prediction.pick ? ", correct" : ", missed") : ""}${marksOf(prediction, fx).slice(1).map((m) => `, ${m.label} ${m.hit ? "correct" : "missed"}`).join("")}`;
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

const chip = (label, prob, picked, verdict) => h("span", { className: "ps-chip" + (picked ? " is-pick" : "") + verdict }, [text("b", {}, label), text("span", {}, prob + "%")]);
const scoreTag = (score) => (score && Number.isFinite(score.home) ? h("span", { className: "ps-score", title: "Likely score" }, [text("small", {}, "Pred"), text("span", {}, score.home + "\u2013" + score.away)]) : null);
const aiTag = (prediction) => (prediction.ai ? text("span", { className: "ps-ai", title: "AI estimate" }, "AI") : null);
const resultIcon = (hit) => (hit === null ? null : h("span", { className: "ps-result " + (hit ? "hit" : "miss") }, [h("i", { "data-lucide": hit ? "circle-check" : "x", style: { width: "15px", height: "15px" } })]));

// Any market other than 1X2: its chips, then the likely score, which every market keeps.
function marketStrip(prediction, fx, market) {
  const view = marketView(prediction, market), hit = verdictOf(market, view, fx);
  const chips = view
    ? view.options.map((o) => chip(o.label, o.prob, o.key === view.pick, o.key === view.pick && hit !== null ? (hit ? " hit" : " miss") : ""))
    : [text("span", { className: "ps-none" }, nameOf(market).none ? "No " + nameOf(market).label.toLowerCase() + " pick yet" : "Not ready")];
  return h("div", { className: "pred-strip", "aria-hidden": "true" }, [
    view?.line ? text("span", { className: "ps-line", title: "Goals added to the home score" }, (view.line > 0 ? "+" : "\u2212") + Math.abs(view.line)) : null,
    ...chips,
    aiTag(prediction),
    scoreTag(prediction.likelyScore),
    resultIcon(hit),
  ]);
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
  const score = prediction.likelyScore;
  return h("div", { className: "pred-strip", "aria-hidden": "true" }, [
    ...OUTCOMES.map(([key, label]) => {
      const picked = prediction.pick === key;
      const verdict = picked && actual ? (actual === key ? " hit" : " miss") : "";
      return h("span", { className: "ps-chip" + (picked ? " is-pick" : "") + verdict }, [text("b", {}, label), text("span", {}, probs[key] + "%")]);
    }),
    aiTag(prediction),
    score && Number.isFinite(score.home) ? h("span", { className: "ps-score", title: "Likely score" }, [text("small", {}, "Pred"), text("span", {}, score.home + "\u2013" + score.away)]) : null,
    actual ? h("span", { className: "ps-result " + (actual === prediction.pick ? "hit" : "miss") }, [h("i", { "data-lucide": actual === prediction.pick ? "circle-check" : "x", style: { width: "15px", height: "15px" } })]) : null,
    ...markChips(marksOf(prediction, fx).slice(1)),
  ]);
}
