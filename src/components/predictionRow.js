// Adds a match row's stored prediction under its team names. Loaded on demand by MatchRow, so the match list itself
// starts without any of this. Only our own server is asked; rows without a stored prediction are left untouched.
import { isFeatureOn } from "../features.js";
import { h } from "../utils/h.js";
import { predictionChips, decorative } from "./Skeleton.js";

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
  // Placeholder chips until the prediction arrives. A match still to be played keeps them while there is none
  // stored yet; one that has started will not get one, so they are taken away.
  const waitingStrip = decorative(h("div", { className: "pred-strip" }, predictionChips()));
  main.append(waitingStrip);
  const upcoming = ["NS", "TBD"].includes(fx?.fixture?.status?.short);
  const giveUp = () => { if (!upcoming) waitingStrip.remove(); };
  whenNear(row, () => {
    // the prediction code loads on first use, so the list itself starts without it
    Promise.all([import("../predictions/engine.js"), import("./PredictionStrip.js")]).then(async ([engine, ui]) => {
      const prediction = await engine.predictFixture(fx);
      let strip = null;
      const paint = () => {
        const market = getMarket(), next = ui.PredictionStrip(prediction, fx, market);
        if (!next) return;
        (strip || waitingStrip).replaceWith(next);
        strip = next;
        main.setAttribute("aria-label", label + ". " + ui.predictionSummary(prediction, fx, market));
      };
      paint();
      if (!strip) return giveUp();
      row.paintPrediction = () => { paint(); };
    }).catch(giveUp); // a missing prediction is never an error on the list
  });
}

