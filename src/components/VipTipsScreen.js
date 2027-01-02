import { isHighScoring } from "../predictions/matchType.js";
import { h, text } from "../utils/h.js";
import { isFeatureOn } from "../features.js";
import { listPredicted } from "../predictions/engine.js";
import { PredictionRow, VIP_MARKETS, BANKER_MIN, isBanker } from "./PredictionCard.js";
import { SkeletonRow } from "./Skeleton.js";
import { adSlot } from "./AdSlot.js";
import { safeMessage } from "../utils/errors.js";
import { leaguePriority } from "../predictions/tiers.js";
import { navigate } from "../router.js";

const MAX_PICKS = 12;

// Today's not-yet-started matches that Scoutwave has predicted, listed by our own server (no football data service).
function loadModelFeed() {
  const today = new Date().toDateString();
  return listPredicted(3).then((all) => {
    const ahead = all.filter(({ fx }) => Date.parse(fx.fixture.date) > Date.now());
    const todays = ahead.filter(({ fx }) => new Date(fx.fixture.date).toDateString() === today);
    return todays
    // Top leagues first. Inside a league, by kick-off time, then the server's confidence rank.
    .sort((a, b) => leaguePriority(a.fx.league) - leaguePriority(b.fx.league) || Date.parse(a.fx.fixture.date) - Date.parse(b.fx.fixture.date) || (a.prediction.order ?? 999) - (b.prediction.order ?? 999) || (b.prediction.pickProb ?? 0) - (a.prediction.pickProb ?? 0));
  });
}

// One collapsible card per league, in the order the picks arrive (top leagues first).
function leagueGroups(shown, market, isLocked, closed) {
  const groups = new Map();
  for (const item of shown) {
    const key = item.fx.league?.id ?? item.fx.league?.name ?? "";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return [...groups].map(([key, list]) => {
    const league = list[0].fx.league || {};
    return h("details", { className: "vt-league", open: !closed.has(key), onToggle: (e) => { if (e.currentTarget.open) closed.delete(key); else closed.add(key); } }, [
      h("summary", {}, [
        league.logo ? h("img", { src: league.logo, alt: "", width: 24, height: 24, loading: "lazy", decoding: "async" }) : null,
        text("strong", {}, league.name || "Other matches"),
        text("span", { className: "vt-count" }, String(list.length)),
        h("i", { "data-lucide": "chevron-down" }),
      ]),
      ...list.map((i) => PredictionRow(i.prediction, i.fx, { locked: isLocked(i), market })),
    ]);
  });
}

function modelFeed(isUnlocked, isVip) {
  const loading = () => [SkeletonRow({ lines: 2 }), SkeletonRow({ lines: 2 })];
  const feed = h("div", { className: "vip-list" }, loading());
  const upsell = h("div", { className: "vt-upsell" }, []);
  upsell.hidden = true;
  const closed = new Set();
  const summary = h("div", { className: "vt-summary" }, []);
  let items = null, market = "1x2";
  const isLocked = ({ fx, prediction }) => prediction.locked === true || !isUnlocked(fx.fixture.id);
  const started = ({ fx }) => Date.parse(fx.fixture.date) <= Date.now();
  const draw = () => {
    if (!items) return;
    items = items.filter((i) => !started(i)); // a match that has kicked off is no longer a tip
    // Filter first, then cap, so a banker or top pick further down the day's list is not lost.
    const matching = market === "banker" ? items.filter((i) => !isLocked(i) && isBanker(i.prediction)) : market === "high" ? items.filter((i) => !isLocked(i) && isHighScoring(i.prediction)) : market === "top" ? items.filter((i) => !isLocked(i) && i.prediction.tip) : items;
    const shown = matching.slice(0, MAX_PICKS);
    const empty = !items.length ? "No more tips for today's matches. Check back tomorrow."
      : market === "high" ? (!isVip && items.some(isLocked) ? "No high-scoring match among your unlocked matches. Premium shows them all." : "No upcoming match has a 60% chance of over 2.5 goals right now.")
      : market === "top" ? (!isVip && items.some(isLocked) ? "No top pick among your unlocked matches. Premium shows them all." : "No match passes the top-pick filter right now.")
      : !isVip && items.some(isLocked) ? "No banker among your unlocked matches. Premium shows every banker."
      : `No pick reaches ${BANKER_MIN}% right now. Check back soon.`;
    feed.replaceChildren(...(shown.length ? leagueGroups(shown, market, isLocked, closed) : [h("div", { className: "empty-state" }, empty)]));
    const day = new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
    summary.replaceChildren(text("h2", {}, day), text("span", {}, shown.length + (shown.length === 1 ? " tip" : " tips")));
    const locked = items.filter(isLocked).length;
    upsell.hidden = isVip || !locked;
    upsell.replaceChildren(...(upsell.hidden ? [] : [
      h("div", {}, [text("strong", {}, "Unlock every pick"), text("span", {}, locked + (locked === 1 ? " match is locked" : " matches are locked"))]),
      h("button", { type: "button", className: "primary-button", onClick: () => navigate("/premium") }, "Get Premium"),
    ]));
  };
  const tabs = h("div", { className: "vt-markets", role: "group", "aria-label": "Prediction type" }, VIP_MARKETS.map(({ id, label }) =>
    h("button", { type: "button", "aria-pressed": String(id === market), onClick: (e) => {
      market = id;
      for (const b of e.currentTarget.parentNode.children) b.setAttribute("aria-pressed", String(b === e.currentTarget));
      draw();
    } }, label)));
  // The chosen filter can start off-screen in the swipe row, so bring it into view once the page is shown.
  requestAnimationFrame(() => {
    const on = tabs.querySelector('[aria-pressed="true"]');
    if (on) tabs.scrollLeft = on.offsetLeft - tabs.offsetLeft - (tabs.clientWidth - on.offsetWidth) / 2;
  });
  const load = () => loadModelFeed().then((found) => { items = found; draw(); }).catch((error) => {
    feed.replaceChildren(h("div", { className: "error-state", role: "alert" }, [text("p", {}, safeMessage(error, "Predictions couldn't be loaded. Try again shortly.")),
      h("button", { type: "button", className: "secondary-button", onClick: () => { feed.replaceChildren(...loading()); load(); } }, "Try again")]));
  });
  load();
  // Checked every minute, and redrawn only when a match has kicked off. Stops once the screen has been left.
  let seen = false, missed = 0;
  const watch = () => setTimeout(() => {
    if (feed.isConnected) seen = true;
    else if (seen || ++missed > 1) return;
    if (items?.some(started)) draw();
    watch();
  }, 60_000)?.unref?.();
  watch();
  return { summary, feed, tabs, upsell };
}

// Predictions | Slip Generator. The generator loads only when its tab is opened.
function slipTab({ isVip, onRequestUpgrade }) {
  const slot = h("div", { className: "slip-slot" });
  let loaded = false;
  return { slot, load: () => { if (loaded) return; loaded = true; slot.replaceChildren(SkeletonRow({ lines: 2 })); import("./SlipGenerator.js").then((m) => slot.replaceChildren(m.SlipGenerator({ isVip, onRequestUpgrade }))).catch(() => { loaded = false; slot.replaceChildren(h("div", { className: "error-state", role: "alert" }, [text("p", {}, "The slip generator couldn't be loaded. Try again shortly.")])); }); } };
}

export function VipTipsScreen({ isUnlocked, isVip = false, onRequestUpgrade = () => {} }) {
  const live = isFeatureOn("predictions");
  const model = live ? modelFeed(isUnlocked, isVip) : null;
  const slip = live ? slipTab({ isVip, onRequestUpgrade }) : null;
  const picksPanel = h("div", { className: "vip-panel" }, []);
  const tabs = live ? h("div", { className: "seg seg-wrap vip-tabs", role: "tablist", "aria-label": "Predictions" }, ["Predictions", "Slip Generator"].map((label, i) =>
    h("button", { type: "button", role: "tab", "aria-selected": String(i === 0), className: i === 0 ? "active" : "", onClick: (e) => {
      for (const b of e.currentTarget.parentNode.children) { const on = b === e.currentTarget; b.classList.toggle("active", on); b.setAttribute("aria-selected", String(on)); }
      picksPanel.hidden = i === 1; slip.slot.hidden = i === 0;
      if (i === 1) slip.load();
    } }, label)
  )) : null;
  if (slip) slip.slot.hidden = true;
  picksPanel.append(...(live ? [
    model.tabs,
    model.summary,
    model.feed,
    model.upsell,
    adSlot("rect"),
    adSlot("banner"),
  ] : [h("div", { className: "empty-state" }, "Predictions are unavailable right now. Check back soon.")]).filter(Boolean));

  return h("main", { className: "screen vip-screen" }, [
    h("section", { className: "vip-hero" }, [
      h("img", { src: "/src/assets/scoutwave-mark-white.png", alt: "", width: 44, height: 44 }),
      h("div", {}, [text("span", {}, "SCOUTWAVE"), text("h1", {}, "VIP tips"), text("p", {}, "Our strongest picks, match by match")]),
    ]),
    tabs,
    h("div", { className: "vip-panel-wrap" }, [picksPanel, slip ? slip.slot : null]),
  ]);
}
