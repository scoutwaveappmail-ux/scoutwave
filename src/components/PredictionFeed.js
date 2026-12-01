// The list of predicted matches on the Premium predictions tab: pick a day (Today, Tomorrow, Later), narrow to a league,
// order by the strongest picks or by kick-off, and page through them. The matches come from our own server in one request
// (the next 3 days), so switching day or league never asks again.
import { h, text } from "../utils/h.js";
import { listPredicted } from "../predictions/engine.js";
import { PredictionRow } from "./PredictionCard.js";
import { SkeletonRow } from "./Skeleton.js";
import { safeMessage } from "../utils/errors.js";

export const PAGE = 12;
export const DAYS = [["today", "Today"], ["tomorrow", "Tomorrow"], ["later", "Later"]];
export const SORTS = [["best", "Top picks"], ["time", "Kick-off"]];

const dayNumber = (d) => d.getFullYear() * 10000 + d.getMonth() * 100 + d.getDate();

// Which tab a kick-off belongs to, by the viewer's own calendar day.
export function bucketOf(iso, now = new Date()) {
  const day = dayNumber(new Date(iso));
  if (day === dayNumber(now)) return "today";
  if (day === dayNumber(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1))) return "tomorrow";
  return "later";
}

// Matches still to come, as { today, tomorrow, later } counts.
export function countByDay(items, now = Date.now()) {
  const counts = { today: 0, tomorrow: 0, later: 0 };
  for (const { fx } of items) if (Date.parse(fx.fixture.date) > now) counts[bucketOf(fx.fixture.date, new Date(now))]++;
  return counts;
}

// The leagues present in a day's matches, the busiest first.
export function leaguesOf(items) {
  const seen = new Map();
  for (const { fx } of items) { const id = fx.league?.id; if (id == null) continue; const have = seen.get(id) || { id, name: fx.league.name || "League", n: 0 }; have.n++; seen.set(id, have); }
  return [...seen.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
}

// What to show for the chosen day, league and order. "best" is the server's ranking (it ranks even matches it keeps locked,
// without a number), then the pick's chance; "time" is plain kick-off order.
export function arrange(items, { day, league = null, sort = "best" }, now = Date.now()) {
  const list = items.filter(({ fx }) => Date.parse(fx.fixture.date) > now && bucketOf(fx.fixture.date, new Date(now)) === day && (league === null || fx.league?.id === league));
  const byTime = (a, b) => Date.parse(a.fx.fixture.date) - Date.parse(b.fx.fixture.date);
  return list.sort(sort === "time" ? byTime : (a, b) => (a.prediction.order ?? 999) - (b.prediction.order ?? 999) || (b.prediction.pickProb ?? 0) - (a.prediction.pickProb ?? 0) || byTime(a, b));
}

export function PredictionFeed({ isUnlocked }) {
  const state = { day: "today", league: null, sort: "best", shown: PAGE };
  let items = null;
  const count = text("span", { className: "muted-count" }, "");
  const feed = h("div", { className: "vip-list" }, [SkeletonRow({ lines: 2 }), SkeletonRow({ lines: 2 })]);
  const controls = h("div", { className: "pred-controls" });
  controls.hidden = true;

  const dayButtons = DAYS.map(([id, label]) => h("button", { type: "button", role: "tab", onClick: () => { state.day = id; state.league = null; state.shown = PAGE; paint(); } }, label));
  const sortButtons = SORTS.map(([id, label]) => h("button", { type: "button", role: "radio", onClick: () => { state.sort = id; state.shown = PAGE; paint(); } }, label));
  const leagueRow = h("div", { className: "slip-chips pred-leagues", role: "group", "aria-label": "Leagues" });
  controls.append(
    h("div", { className: "seg pred-days", role: "tablist", "aria-label": "Day" }, dayButtons),
    h("div", { className: "seg pred-sort", role: "radiogroup", "aria-label": "Order" }, sortButtons),
    leagueRow,
  );

  const mark = (button, on) => { button.classList.toggle("active", on); button.setAttribute(button.getAttribute("role") === "tab" ? "aria-selected" : "aria-checked", String(on)); };

  function paint() {
    const counts = countByDay(items);
    DAYS.forEach(([id, label], i) => { dayButtons[i].textContent = label + (counts[id] ? " \u00b7 " + counts[id] : ""); mark(dayButtons[i], state.day === id); });
    SORTS.forEach(([id], i) => mark(sortButtons[i], state.sort === id));

    const ofDay = arrange(items, { day: state.day, sort: state.sort });
    const leagues = leaguesOf(ofDay);
    if (state.league !== null && !leagues.some((l) => l.id === state.league)) state.league = null;
    leagueRow.hidden = leagues.length < 2;
    leagueRow.replaceChildren(...[{ id: null, name: "All leagues" }, ...leagues].map((l) => {
      const button = h("button", { type: "button", className: "slip-chip", "aria-pressed": String(state.league === l.id), onClick: () => { state.league = l.id; state.shown = PAGE; paint(); } }, l.name);
      return button;
    }));

    const list = arrange(items, { day: state.day, league: state.league, sort: state.sort });
    count.textContent = list.length + (list.length === 1 ? " pick" : " picks");
    const rows = list.slice(0, state.shown).map(({ fx, prediction }) => PredictionRow(prediction, fx, { locked: prediction.locked === true || !isUnlocked(fx.fixture.id) }));
    if (list.length > state.shown) {
      const left = list.length - state.shown;
      rows.push(h("button", { type: "button", className: "secondary-button pred-more", onClick: () => { state.shown += PAGE; paint(); } }, "Show " + Math.min(PAGE, left) + " more (" + left + " left)"));
    }
    if (!rows.length) {
      const other = DAYS.find(([id]) => id !== state.day && counts[id]);
      rows.push(h("div", { className: "empty-state" }, [
        text("p", {}, state.day === "today" ? "No predicted matches left today." : "No predicted matches for this day yet."),
        other ? h("button", { type: "button", className: "slip-gate-link", onClick: () => { state.day = other[0]; state.league = null; state.shown = PAGE; paint(); } }, "See " + other[1].toLowerCase() + " (" + counts[other[0]] + ")") : text("p", {}, "Predictions are added before each match. Check back later."),
      ]));
    }
    feed.replaceChildren(...rows);
  }

  function load() {
    feed.replaceChildren(SkeletonRow({ lines: 2 }), SkeletonRow({ lines: 2 }));
    count.textContent = "";
    listPredicted(3).then((found) => {
      items = found;
      const counts = countByDay(items);
      state.day = (DAYS.find(([id]) => counts[id]) || DAYS[0])[0]; // open on the first day that has matches
      controls.hidden = false;
      paint();
    }).catch((error) => {
      controls.hidden = true;
      feed.replaceChildren(h("div", { className: "error-state", role: "alert" }, [
        text("p", {}, safeMessage(error, "Predictions couldn't be loaded. Try again shortly.")),
        h("button", { type: "button", className: "slip-gate-link", onClick: load }, "Try again"),
      ]));
    });
  }
  load();
  return { controls, feed, count };
}
