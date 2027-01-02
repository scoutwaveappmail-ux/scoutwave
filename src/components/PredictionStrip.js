// The prediction inside a match row: the chances as chips with the predicted score, and once the match is over, which
// calls came in. For someone who hasn't unlocked it, a quiet lock with how
// sure the model is (never the pick or any number). Built from what the server has stored: nothing here asks the
// football data service for anything.
import { h, text } from "../utils/h.js";
import { predictionChips } from "./Skeleton.js";
import { isFinished } from "../utils/fixtures.js";
import { marksFor, fitsScore } from "../predictions/metrics.js";
import { MARKETS, marketView, marketHit } from "../predictions/markets.js";

const SAFE_LABEL = { "1x": "1X", x2: "X2", over15: "Over 1.5", under35: "Under 3.5" };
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

// Chips: every option with its chance, the tipped one marked, then the predicted score. After the match the tipped
// chip is green if it came in and struck through if it didn't.
const tone = (hit) => (hit === null ? " pick" : hit ? " hit" : " miss");
const optionChip = (label, prob, picked, hit) => h("span", { className: "ps-chip" + (picked ? tone(hit) : "") }, [text("b", {}, label), text("span", {}, prob + "%")]);
const scoreTag = (score, hit) => (score && Number.isFinite(score.home) ? h("span", { className: "ps-score" }, [
  text("b", {}, score.home + "\u2013" + score.away),
  hit === null ? null : h("i", { "data-lucide": hit ? "check" : "x", className: hit ? "hit" : "miss", style: { width: "14px", height: "14px" } }),
]) : null);
const strip = (...rows) => h("div", { className: "pred-strip", "aria-hidden": "true" }, rows.filter(Boolean));
const row = (children) => h("div", { className: "ps-row" }, children.filter(Boolean));

// Any market other than 1X2.
function marketStrip(prediction, fx, market) {
  const view = marketView(prediction, market);
  if (!view && !nameOf(market).none) return strip(...predictionChips());
  if (!view) return strip(row([text("span", { className: "ps-none" }, "No " + nameOf(market).label.toLowerCase() + " tip yet"), scoreTag(prediction.likelyScore, null)]));
  const hit = verdictOf(market, view, fx);
  const line = view.line ? (view.line > 0 ? "+" : "\u2212") + Math.abs(view.line) : "";
  return strip(row([
    line ? text("span", { className: "ps-line" }, line) : null,
    ...view.options.map((o) => optionChip(o.label, o.prob, o.key === view.pick, hit)),
    scoreTag(prediction.likelyScore, hit),
  ]));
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
  const hit = actual ? actual === prediction.pick : null;
  // Once the match is over, how the other calls did. Before that, only the safer pick when there is one.
  const marks = marksOf(prediction, fx).filter((m) => m.key !== "winner");
  const safe = !isFinished(fx?.fixture?.status?.short) && prediction.safe?.market && fitsScore("safe", prediction.safe.market, prediction.likelyScore) ? SAFE_LABEL[prediction.safe.market] : null;
  return strip(
    row([...[["1", "home"], ["X", "draw"], ["2", "away"]].map(([label, k]) => optionChip(label, probs[k], k === prediction.pick, hit)), scoreTag(prediction.likelyScore, hit)]),
    marks.length ? row(markChips(marks)) : null,
    safe ? row([h("span", { className: "ps-mark safe" }, [text("span", {}, "Safer pick: " + safe + (prediction.safe.prob ? " " + prediction.safe.prob + "%" : ""))])]) : null,
  );
}
