// Adds a match row's stored prediction under its team names. Loaded on demand by MatchRow, so the match list itself
// starts without any of this. Only our own server is asked; rows without a stored prediction are left untouched.
import { isFeatureOn } from "../features.js";

// Ask for a row's prediction only when it is about to be seen, so a long day's list doesn't ask about every match at once.
let watcher = null;
const waiting = new WeakMap();
function whenNear(el, run) {
  if (typeof IntersectionObserver === "undefined") return run();
  watcher ||= new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      watcher.unobserve(entry.target);
      const fn = waiting.get(entry.target); waiting.delete(entry.target); fn?.();
    }
  }, { rootMargin: "320px 0px" });
  waiting.set(el, run); watcher.observe(el);
}

// The stored prediction for this match, set into the row once it arrives. Rows without one stay exactly as they were.
// getMarket: which market the list is sorted by. row.paintPrediction() redraws the strip after it changes.
export function showPrediction(row, fx, label, main = row.children[0], getMarket = () => "1x2") { // main: the button the strip goes into
  if (!isFeatureOn("predictions")) return; // switched off: the row asks for nothing
  let strip = null;
  // the prediction code loads on first use, so the list itself starts without it
  const load = () => {
    Promise.all([import("../predictions/engine.js"), import("./PredictionStrip.js")]).then(async ([engine, ui]) => {
      const prediction = await engine.predictFixture(fx);
      const paint = () => {
        const market = getMarket(), next = ui.PredictionStrip(prediction, fx, market);
        if (!next) return;
        if (strip) strip.replaceWith(next); else main.append(next);
        strip = next;
        main.setAttribute("aria-label", label + ". " + ui.predictionSummary(prediction, fx, market));
      };
      if (strip) return; // an earlier check already drew it
      paint();
      if (!strip) return;
      delete row.recheckPrediction;
      row.paintPrediction = () => { paint(); };
    }).catch(() => {}); // a missing prediction is never an error on the list
  };
  // An upcoming match with no pick yet is checked again later (HomeScreen calls this).
  if (fx.fixture?.status?.short === "NS") row.recheckPrediction = load;
  whenNear(row, load);
}

