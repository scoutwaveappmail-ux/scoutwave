import { h, text } from "../utils/h.js";
import { leaguePriority } from "../predictions/tiers.js";
import { getFixturesByDate, peekFixturesByDate } from "../api/footballApi.js";
import { localDateISO, groupByLeague, isLive, statusLabel } from "../utils/fixtures.js";
import { observeFixtures } from "../liveAlerts.js";
import { store } from "../store.js";
import { pollMs } from "../perf.js";
import { DateStrip } from "./DateStrip.js";
import { isFeatureOn } from "../features.js";
import { MatchRow } from "./MatchRow.js";
import { metaLine } from "../utils/ui.js";
import { SkeletonMatchList } from "./Skeleton.js";
import { appendInPieces } from "../utils/chunked.js";
import { safeMessage } from "../utils/errors.js";

function leagueSection(group, props) {
  const { league, items } = group;
  return h("section", { className: "ios-league-section" }, [
    h("header", { className: "ios-league-header" }, [
      h("div", { className: "ios-league-title" }, [
        league.logo ? h("img", { className: "ios-league-logo", src: league.logo, alt: "", loading: "lazy", width: "18", height: "18" }) : h("span", { className: "ios-league-dot" }),
        metaLine([league.name || "Football", league.country], "meta-line ios-league-name"),
      ]),
      text("span", { className: "mono ios-league-count" }, String(items.length)),
    ]),
    h("div", { className: "ios-match-list" },
      items.map((fx) => MatchRow(fx, {
        isFavorite: (props.favoriteMatchIds || []).includes(fx.fixture?.id),
        onOpen: props.onOpenMatch,
        onToggleFavorite: props.onToggleFavorite,
        market: currentMarket,
      }))
    ),
  ]);
}

// All matches, or only the matches with a stored prediction. Kept here so it survives a redraw or a change of day.
let matchFilter = "all";
let statusFilter = "all";
let marketFilter = "1x2";
const currentMarket = () => marketFilter;
const STATUS_VIEWS = [
  ["all", "All", () => true],
  ["live", "Live", (s) => isLive(s)],
  ["upcoming", "Upcoming", (s) => ["NS", "TBD"].includes(s)],
  ["finished", "Finished", (s) => ["FT", "AET", "PEN", "AWD", "WO"].includes(s)],
  ["off", "Postponed", (s) => ["PST", "CANC", "ABD", "SUSP"].includes(s)],
];

export function HomeScreen(props) {
  const offset = props.selectedDayOffset || 0;
  const date = localDateISO(offset);

  const content = h("div", { className: "ios-home-content" });
  const root = h("main", { className: "screen home-screen ios-home" }, [
    h("header", { className: "home-header ios-large-header" }, [
      h("div", { className: "home-title-wrap", "aria-label": "Scoutwave" }, [
        h("img", { className: "home-logo logo-on-light", src: "/src/assets/scoutwave-wordmark.png", alt: "", width: "181", height: "28", decoding: "async" }),
        h("img", { className: "home-logo logo-on-dark", src: "/src/assets/scoutwave-wordmark-dark.png", alt: "", width: "181", height: "28", decoding: "async" }),
      ]),
      h("div", { className: "header-actions" }, [
        h("button", { type: "button", className: "header-icon", "aria-label": "Open calendar", "aria-haspopup": "dialog", onClick: () => import("./Calendar.js").then((m) => m.openCalendar({ selectedOffset: offset, onSelect: props.onSelectDay })) }, [h("i", { "data-lucide": "calendar" })]),
        h("button", { className: "header-icon", onClick: props.onOpenSearch, "aria-label": "Search" }, [h("i", { "data-lucide": "search" })]),
        h("button", { className: "header-icon", onClick: props.onOpenProfile, "aria-label": "Profile" }, [h("i", { "data-lucide": "circle-user-round" })]),
      ]),
    ]),
    DateStrip({ selectedOffset: offset, onSelectDay: props.onSelectDay }),
    statusBar(),
    isFeatureOn("predictions") ? marketBar() : null,
    content,
  ]);

  // One row: "Predicted" is its own on/off switch, so it combines with any status chip.
  function statusBar() {
    const canPredict = isFeatureOn("predictions");
    if (!canPredict) matchFilter = "all";
    const bar = h("div", { className: "status-chips", role: "group", "aria-label": "Filter matches" });
    const redraw = () => { paint(); if (loaded) showRows(lastRows); };
    const chip = (label, pressed, onClick) => text("button", { type: "button", "aria-pressed": String(pressed), onClick }, label);
    // Chips are updated in place after the first draw, so a swiped row never jumps back when one is tapped.
    const paint = () => { const next = [
      canPredict ? chip("Predicted", matchFilter === "predicted", () => { matchFilter = matchFilter === "predicted" ? "all" : "predicted"; redraw(); }) : null,
      ...STATUS_VIEWS.map(([id, label]) => chip(label, statusFilter === id, () => { statusFilter = id; redraw(); })),
    ].filter(Boolean);
      if (!bar.children.length) bar.append(...next);
      else next.forEach((b, i) => bar.children[i].setAttribute("aria-pressed", b.getAttribute("aria-pressed")));
    };
    paint();
    return bar;
  }

  // Which prediction each row shows. The bar loads just after the first screen; only the strips are redrawn when it
  // is used, so the list, its scroll position and its ads stay put.
  function marketBar() {
    const holder = h("div", { className: "market-bar" });
    import("./MarketBar.js").then((m) => m.fillMarketBar(holder, {
      selected: currentMarket,
      onSelect: (id) => {
        marketFilter = id;
        content.querySelectorAll("[data-fixture]").forEach((row) => row.paintPrediction?.());
      },
    })).catch(() => holder.remove());
    return holder;
  }

  // Live scores: while today's list has a match in play, refresh it once a
  // minute. Goals / half time / full time on starred matches trigger the live
  // alerts; the list is only redrawn when a status changes.
  let lastRows = [];
  let loaded = false;
  const shape = (rows) => rows.map((fx) => fx.fixture?.id + ":" + fx.fixture?.status?.short).sort().join(",");
  // In play, or due to have kicked off since the list was loaded.
  const mayBeLive = (fx) => {
    if (isLive(fx.fixture?.status?.short)) return true;
    const since = Date.now() - Date.parse(fx.fixture?.date);
    return fx.fixture?.status?.short === "NS" && since >= 0 && since < 6 * 3_600_000; // a late result is still waited for
  };
  // Yesterday too: a late kick-off can still be playing after midnight.
  if (offset === 0 || offset === -1) {
    const timer = window.setInterval(async () => {
      if (!root.isConnected) { window.clearInterval(timer); return; }
      if (document.hidden || !lastRows.some(mayBeLive)) return;
      try {
        const rows = await getFixturesByDate(date);
        if (!root.isConnected) return;
        observeFixtures(rows, { only: store.getState().favorites.match || [] });
        // A redraw of the whole list stutters and can jump, so it is kept for a match added, removed or changing
        // status. Goals and minutes are written into the rows already on screen.
        // Rebuilding the list would reload every ad in it (extra ad views and a blank flash). So in the unfiltered
        // list, a match that only changed status has just its own row replaced.
        const ids = (list) => list.map((fx) => fx.fixture?.id).sort().join(",");
        const changed = shape(rows) !== shape(lastRows);
        if (changed && (ids(rows) !== ids(lastRows) || statusFilter !== "all" || matchFilter !== "all")) return void showRows(rows);
        const before = new Map(lastRows.map((fx) => [fx.fixture?.id, fx.fixture?.status?.short]));
        const fresh = new Map(rows.map((fx) => [fx.fixture?.id, fx]));
        // The same objects are kept and updated, so rows still waiting to be drawn get the new numbers too.
        for (const fx of lastRows) {
          Object.assign(fx, fresh.get(fx.fixture?.id));
          const row = content.querySelector(`[data-fixture="${Number(fx.fixture?.id)}"]`);
          if (!row) continue;
          if (before.get(fx.fixture?.id) !== fx.fixture?.status?.short) {
            row.replaceWith(MatchRow(fx, {
              isFavorite: (store.getState().favorites.match || []).includes(fx.fixture?.id),
              onOpen: props.onOpenMatch,
              onToggleFavorite: props.onToggleFavorite,
              market: currentMarket,
            }));
            continue;
          }
          row.querySelectorAll(".ios-score").forEach((node, i) => { node.textContent = (i ? fx.goals?.away : fx.goals?.home) ?? "\u2013"; });
          const minute = isLive(fx.fixture?.status?.short) && row.querySelector(".ios-live-status span:last-child");
          if (minute) minute.textContent = statusLabel(fx);
        }
        if (changed) import("../predictions/tracker.js").then((m) => m.gradeFixtures(lastRows)).catch(() => {});
      } catch {
        // Keep showing the last good list; the next tick retries.
      }
    }, pollMs(60_000));
  }

  // Matches still without a pick are checked again every 5 minutes, in case the server has recorded one since.
  const recheck = window.setInterval(() => {
    if (!root.isConnected) return void window.clearInterval(recheck);
    if (!document.hidden) content.querySelectorAll("[data-fixture]").forEach((row) => row.recheckPrediction?.());
  }, 5 * 60_000 + 1000);

  let drawn = 0;
  function showRows(rows) {
    lastRows = rows;
    loaded = true;
    // Settle predictions for any matches that have finished. The tracker (and the prediction model it uses)
    // loads on first use, not at startup.
    import("../predictions/tracker.js").then((m) => m.gradeFixtures(rows)).catch(() => {});
    observeFixtures(rows, { only: store.getState().favorites.match || [] });
    content.replaceChildren();
    content.removeAttribute("aria-busy");
    if (!rows.length) {
      drawn++;
      content.appendChild(h("div", { className: "empty-state" }, "No matches scheduled for this day."));
      return;
    }
    const [, label, fits] = STATUS_VIEWS.find(([id]) => id === statusFilter);
    const wanted = rows.filter((fx) => fits(fx.fixture?.status?.short));
    const mine = ++drawn; // a newer draw (live refresh, day change, filter) makes any unfinished older one stop
    // Box ads between match rows: after the 3rd match, then every 10 matches, 5 at most. The ad code loads on
    // demand, so it never delays the scores.
    let shown = 0;
    let ads = 0;
    const section = (group) => {
      const node = leagueSection(group, props);
      for (const row of [...node.querySelector(".ios-match-list").children]) {
        shown++;
        if (ads >= 5 || (shown - 3) % 10 !== 0) continue;
        ads++;
        const spot = h("div", { className: "feed-ad-spot" });
        row.after(spot);
        import("./AdSlot.js").then((m) => { const ad = m.adSlot("rect"); if (ad) spot.replaceWith(ad); else spot.remove(); }).catch(() => spot.remove());
      }
      return node;
    };
    const draw = (list, rankOf) => {
      appendInPieces(content, groupByLeague(list, rankOf), section, { first: 10, isStale: () => mine !== drawn });
    };
    const none = (message) => content.appendChild(h("div", { className: "empty-state" }, message));
    if (!wanted.length) return void none(`No ${label.toLowerCase()} matches on this day.`);
    if (matchFilter !== "predicted") return void draw(wanted);
    content.setAttribute("aria-busy", "true");
    content.append(SkeletonMatchList({ leagues: 2, rows: 3 }));
    // Locked (Premium) predictions count too: the match has one, even if the pick is hidden.
    import("../predictions/engine.js").then(async (engine) => {
      const found = await Promise.all(wanted.map((fx) => engine.predictFixture(fx)));
      if (mine !== drawn) return;
      content.replaceChildren();
      content.removeAttribute("aria-busy");
      const list = wanted.filter((_, i) => found[i]);
      if (list.length) draw(list, leaguePriority);
      else content.appendChild(h("div", { className: "empty-state" }, "No predicted matches for this day."));
    }).catch((error) => { if (mine === drawn) showError(error); });
  }

  function showError(error) {
    content.replaceChildren();
    content.removeAttribute("aria-busy");
    content.appendChild(h("div", { className: "error-state" }, [
      text("p", {}, safeMessage(error, "Football matches could not be loaded.")),
      h("button", { type: "button", className: "secondary-button", onClick: load }, "Try again"),
    ]));
  }

  function load() {
    content.replaceChildren();
    content.setAttribute("aria-busy", "true");
    content.append(SkeletonMatchList({ leagues: 2, rows: 3 }));
    getFixturesByDate(date).then(showRows).catch(showError);
  }

  // Fresh cache -> paint synchronously (no flash when the app re-renders).
  const cached = peekFixturesByDate(date);
  if (cached) showRows(cached);
  else load();

  return root;
}
