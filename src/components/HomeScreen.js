import { h, text } from "../utils/h.js";
import { getFixturesByDate, peekFixturesByDate } from "../api/footballApi.js";
import { localDateISO, groupByLeague, isLive } from "../utils/fixtures.js";
import { observeFixtures } from "../liveAlerts.js";
import { store } from "../store.js";
import { pollMs } from "../perf.js";
import { DateStrip } from "./DateStrip.js";
import { ClubWordmark } from "../utils/wordmark.js";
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
      }))
    ),
  ]);
}

function clubPrompt(props) {
  const slot = h("div", { className: "club-tiles-slot" });
  import("./ClubPicker.js").then((m) => slot.replaceChildren(m.ClubTiles({ onSelect: props.onPickClub, variant: "row" }))).catch(() => {});
  return h("section", { className: "club-prompt card" }, [
    h("div", { className: "club-prompt-copy" }, [
      text("strong", {}, "Which club do you support?"),
      text("p", {}, "Pick yours and the whole app wears its colours and crest."),
    ]),
    slot,
    props.onOpenAppearance ? text("button", { type: "button", className: "club-prompt-more", onClick: props.onOpenAppearance }, "Another club? Search for it") : null,
    h("button", { type: "button", className: "club-prompt-skip", onClick: props.onSnoozeClub }, "Not now"),
  ]);
}

// "Your club": next match, live score or result as a card (loads after the page, only for supporters).
const clubWidget = () => { const slot = h("div", { className: "club-widget-slot" }); import("./ClubWidget.js").then((m) => m.mountClubWidget(slot)).catch(() => {}); return slot; };

export function HomeScreen(props) {
  const offset = props.selectedDayOffset || 0;
  const date = localDateISO(offset);

  const content = h("div", { className: "ios-home-content" });
  const root = h("main", { className: "screen home-screen ios-home" }, [
    h("header", { className: "home-header ios-large-header" }, [
      h("div", { className: "home-title-wrap", "aria-label": "Scoutwave" }, [
        h("img", { className: "home-logo logo-on-light", src: "/src/assets/scoutwave-wordmark.png", alt: "", width: "181", height: "28", decoding: "async" }),
        h("img", { className: "home-logo logo-on-dark", src: "/src/assets/scoutwave-wordmark-dark.png", alt: "", width: "181", height: "28", decoding: "async" }),
        ClubWordmark(178),
      ]),
      h("div", { className: "header-actions" }, [
        props.club ? h("button", { className: "header-icon header-crest", onClick: props.onOpenAppearance, "aria-label": "Your club: " + props.club.name }, [h("img", { className: "club-crest", src: props.club.logo, alt: "", width: "28", height: "28", decoding: "async" })]) : null,
        h("button", { className: "header-icon", onClick: props.onOpenSearch, "aria-label": "Search" }, [h("i", { "data-lucide": "search" })]),
        h("button", { className: "header-icon", onClick: props.onOpenProfile, "aria-label": "Profile" }, [h("i", { "data-lucide": "circle-user-round" })]),
      ]),
    ]),
    props.showClubPrompt ? clubPrompt(props) : null,
    props.club && !offset ? clubWidget() : null,
    DateStrip({ selectedOffset: offset, onSelectDay: props.onSelectDay }),
    content,
  ]);

  // Live scores: while today's list has a match in play, refresh it once a
  // minute. Goals / half time / full time on starred matches trigger the live
  // alerts; the list is only redrawn when something actually changed.
  let lastRows = [];
  const signature = (rows) => rows.map((fx) => [fx.fixture?.id, fx.fixture?.status?.short, fx.goals?.home, fx.goals?.away].join(":")).join(",");
  if (offset === 0) {
    const timer = window.setInterval(async () => {
      if (!root.isConnected) { window.clearInterval(timer); return; }
      if (document.hidden || !lastRows.some((fx) => isLive(fx.fixture?.status?.short))) return;
      try {
        const rows = await getFixturesByDate(date);
        if (!root.isConnected) return;
        observeFixtures(rows, { only: store.getState().favorites.match || [] });
        if (signature(rows) !== signature(lastRows)) showRows(rows);
      } catch {
        // Keep showing the last good list; the next tick retries.
      }
    }, pollMs(60_000));
  }

  let drawn = 0;
  function showRows(rows) {
    lastRows = rows;
    // Settle predictions for any matches that have finished. The tracker (and the prediction model it uses)
    // loads on first use, not at startup.
    import("../predictions/tracker.js").then((m) => m.gradeFixtures(rows)).catch(() => {});
    observeFixtures(rows, { only: store.getState().favorites.match || [] });
    content.replaceChildren();
    content.removeAttribute("aria-busy");
    if (!rows.length) {
      content.appendChild(h("div", { className: "empty-state" }, "No matches scheduled for this day."));
      return;
    }
    const mine = ++drawn; // a newer draw (live refresh, day change) makes any unfinished older one stop
    appendInPieces(content, groupByLeague(rows), (group) => leagueSection(group, props), { first: 10, isStale: () => mine !== drawn });
    // One banner after the third competition. The ad code loads on demand, so it never delays the scores.
    if (content.children.length >= 3) {
      import("./AdSlot.js").then((m) => {
        const ad = mine === drawn && content.isConnected ? m.adSlot("banner") : null;
        const third = content.children[2];
        if (ad && third?.classList.contains("ios-league-section")) third.after(ad);
      }).catch(() => {});
    }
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
