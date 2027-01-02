// The match page's Overview: live numbers, goals and cards, recent form and past meetings, in that order.
// Every card stays hidden until there is real data for it.
import { h, text } from "../utils/h.js";
import { getFixtureStatistics, getFixtureEvents, getTeamFixtures } from "../api/footballApi.js";
import { isFinished, resultFor } from "../utils/fixtures.js";
import { goalSides, formLetters, isScoredGoal, isRedCard } from "../utils/matchEvents.js";

const card = (title, ...children) => h("div", { className: "card mo-card" }, [title ? text("h3", { className: "mo-title" }, title) : null, ...children]);
const number = (v) => parseFloat(String(v ?? "").replace("%", ""));

function ring(label, home, away) {
  const a = number(home) || 0, b = number(away) || 0, share = a + b ? (a / (a + b)) * 100 : 50;
  return h("div", { className: "mo-ring-item", role: "group", "aria-label": `${label}: ${home ?? 0} to ${away ?? 0}` }, [
    text("span", { className: "mo-label" }, label),
    h("div", { className: "mo-ring-row" }, [
      text("strong", { className: "mono" }, String(home ?? 0)),
      h("span", { className: "mo-ring", style: { background: `conic-gradient(var(--mo-away) 0 ${100 - share}%, var(--mo-home) 0)` }, "aria-hidden": "true" }),
      text("strong", { className: "mono" }, String(away ?? 0)),
    ]),
  ]);
}

function statsCard(rows) {
  if (!Array.isArray(rows) || rows.length < 2) return null;
  const [homeMap, awayMap] = rows.map((t) => new Map((t.statistics || []).map((s) => [s.type, s.value])));
  const has = (type) => homeMap.get(type) != null || awayMap.get(type) != null;
  const rings = [["Total Shots", "Shots"], ["Passes %", "Pass accuracy"], ["Ball Possession", "Possession"]].filter(([t]) => has(t))
    .map(([type, label]) => ring(label, homeMap.get(type), awayMap.get(type)));
  const val = (map, type) => number(map.get(type)) || 0;
  // Corners and cards sit either side of the shot bars, as small icon-over-number columns.
  const tallies = [["Corner Kicks", "corner", "Corners"], ["Yellow Cards", "yellow", "Yellow cards"], ["Red Cards", "red", "Red cards"]].filter(([t]) => has(t));
  const column = (map, list) => h("div", { className: "mo-tallies" }, list.map(([type, kind, label]) =>
    h("span", { className: "mo-tally", role: "img", "aria-label": `${label}: ${val(map, type)}` }, [h("i", { className: "mo-icon " + kind }), text("b", { className: "mono" }, String(val(map, type)))])));
  const bars = [[["Shots on Goal"], "Shots on target"], [["Shots off Goal", "Blocked Shots"], "Shots off target / blocked"]].filter(([types]) => types.some(has)).map(([types, label]) => {
    const [a, b] = [homeMap, awayMap].map((map) => types.reduce((sum, t) => sum + val(map, t), 0));
    return h("div", { className: "mo-bar-row" }, [
      text("strong", { className: "mono" }, String(a)),
      h("div", {}, [text("span", { className: "mo-label" }, label), h("span", { className: "mo-bar" + (a + b ? "" : " none"), "aria-hidden": "true" }, [h("i", { style: { width: (a + b ? (a / (a + b)) * 100 : 50) + "%" } })])]),
      text("strong", { className: "mono" }, String(b)),
    ]);
  });
  if (!rings.length && !bars.length && !tallies.length) return null;
  const lower = tallies.length || bars.length ? h("div", { className: "mo-shots" }, [column(homeMap, tallies), h("div", { className: "mo-bars" }, bars), column(awayMap, [...tallies].reverse())]) : null;
  return card(null, rings.length ? h("div", { className: "mo-rings" }, rings) : null, lower);
}

// Goals and cards placed on a 0' to 90' line: home above, away below.
function timelineCard(events, fx) {
  if (!Array.isArray(events)) return null;
  const sides = goalSides(events, fx);
  const marks = events.map((e) => {
    const type = String(e.type || "").toLowerCase();
    const goal = isScoredGoal(e);
    if ((!goal && type !== "card") || e.time?.elapsed == null) return null;
    const away = goal ? sides.get(e) === "away" : e.team?.id === fx.teams?.away?.id;
    const end = events.some((x) => (x.time?.elapsed ?? 0) > 90) ? 120 : 90; // matches the labels under the line
    return h("i", { className: "mo-mark " + (goal ? "goal" : isRedCard(e) ? "red" : "yellow") + (away ? " away" : ""), style: { left: (e.time.elapsed / end) * 100 + "%" }, role: "img", "aria-label": `${e.time.elapsed}' ${goal ? "goal" : "card"}, ${e.team?.name || ""}` });
  }).filter(Boolean);
  if (!marks.length) return null;
  const late = events.some((e) => (e.time?.elapsed ?? 0) > 90);
  // Each team is named on its own side of the line: home above, away below.
  const side = (team, fallback) => h("div", { className: "mo-side" }, [
    team?.logo ? h("img", { src: team.logo, alt: "", width: "16", height: "16" }) : null,
    text("span", {}, team?.name || fallback),
  ]);
  return card(null, side(fx.teams?.home, "Home"), h("div", { className: "mo-line" }, marks), side(fx.teams?.away, "Away"), h("div", { className: "mo-axis mono" }, [text("span", {}, "0'"), text("span", {}, late ? "" : "45'"), text("span", {}, late ? "120'" : "90'")]));
}

// Newest first, like a live feed. Each goal shows the score it made; away events sit on the right.
function eventsCard(events, fx) {
  if (!Array.isArray(events)) return null;
  const score = { home: 0, away: 0 };
  const sides = goalSides(events, fx);
  const when = (e) => (e.time?.elapsed ?? 0) + (e.time?.extra ?? 0) / 100;
  const items = [...events].sort((a, b) => when(a) - when(b)).map((e) => {
    const type = String(e.type || "").toLowerCase();
    const goal = isScoredGoal(e);
    const sub = type === "subst";
    if (!goal && !sub && type !== "card") return null;
    let away = e.team?.id === fx.teams?.away?.id;
    if (goal) {
      away = sides.get(e) === "away";
      score[away ? "away" : "home"]++;
    }
    return { goal, first: (e.time?.elapsed ?? 0) <= 45, node: h("li", { className: "mo-event" + (away ? " away" : "") + (goal ? " goal" : "") }, sub ? [
      text("span", { className: "mo-minute mono" }, (e.time?.elapsed ?? "\u2013") + (e.time?.extra ? "+" + e.time.extra : "") + "'"),
      // Provider convention: "player" is leaving, "assist" is coming on.
      h("span", { className: "mo-subs" }, [[e.assist?.name, "on", "\u2192", "On: "], [e.player?.name, "off", "\u2190", "Off: "]].filter(([name]) => name).map(([name, kind, arrow, say]) => h("span", { className: "mo-sub " + kind, "aria-label": say + name }, [text("i", { "aria-hidden": "true" }, arrow), text("span", {}, name)]))),
    ] : [
      text("span", { className: "mo-minute mono" }, (e.time?.elapsed ?? "\u2013") + (e.time?.extra ? "+" + e.time.extra : "") + "'"),
      goal ? text("strong", { className: "mo-score mono" }, `${score.home}-${score.away}`) : h("span", { className: "mo-cardmark" + (isRedCard(e) ? " red" : ""), role: "img", "aria-label": e.detail || "Card" }),
      text("span", { className: "mo-player" }, e.player?.name || ""),
    ]) };
  }).filter(Boolean).reverse();
  if (!items.length) return null;
  const nodes = items.map((i) => i.node);
  // Newest first, so the half-time line sits just above the first half's events.
  const ht = fx.score?.halftime;
  if (Number.isFinite(ht?.home) && !["1H", "HT"].includes(fx.fixture?.status?.short)) {
    const at = items.findIndex((i) => i.first);
    nodes.splice(at < 0 ? nodes.length : at, 0, h("li", { className: "mo-break goal" }, [text("span", {}, `HT ${ht.home}-${ht.away}`)]));
  }
  const list = h("ul", { className: "mo-events" }, nodes);
  const only = h("button", { type: "button", className: "mo-toggle", "aria-pressed": "false", onClick: () => {
    const on = only.getAttribute("aria-pressed") !== "true";
    only.setAttribute("aria-pressed", String(on));
    list.classList.toggle("goals-only", on);
  } }, "Goals only");
  return card(null, h("div", { className: "mo-head" }, [text("h3", { className: "mo-title" }, "Events"), only]), list);
}

const crest = (team) => (team?.logo ? h("img", { className: "mo-crest", src: team.logo, alt: team.name || "", loading: "lazy" }) : text("span", { className: "mo-crest-name" }, team?.name || ""));

function formRow(team, rows, before) {
  const letters = formLetters(rows, team.id, before, resultFor);
  if (!letters.length) return null;
  // The same finished matches the letters come from, for goals scored and let in.
  const played = (rows || []).filter((r) => isFinished(r.fixture?.status?.short) && Date.parse(r.fixture?.date) < Date.parse(before) && r.goals?.home != null)
    .sort((a, b) => Date.parse(b.fixture.date) - Date.parse(a.fixture.date)).slice(0, letters.length);
  let scored = 0, conceded = 0;
  for (const r of played) {
    const home = r.teams?.home?.id === team.id;
    scored += home ? r.goals.home : r.goals.away;
    conceded += home ? r.goals.away : r.goals.home;
  }
  const wins = Math.round((letters.filter((l) => l === "W").length / letters.length) * 100);
  return h("div", { className: "mo-form-row" }, [
    crest(team),
    h("span", { className: "mo-letters" }, letters.map((l) => text("b", { className: "mo-letter " + l }, l))),
    text("span", { className: "mono" }, String(scored)), text("span", { className: "mono" }, String(conceded)), text("span", { className: "mono" }, wins + "%"),
  ]);
}

// A card's place is held in order, and filled (or left empty) when its data arrives.
function slot(promise, build) {
  const holder = h("div", { className: "mo-slot" });
  promise.then((data) => { const node = build(data); if (node) holder.append(node); }).catch(() => {});
  return holder;
}

export function matchOverview(fx) {
  const { home = {}, away = {} } = fx.teams || {};
  const status = fx.fixture?.status?.short;
  const started = !["NS", "TBD", "PST", "CANC"].includes(status);
  const saved = (key) => (isFinished(status) && fx[key]?.length ? Promise.resolve(fx[key]) : null);
  const teamRows = (team) => (team.id ? getTeamFixtures(team.id, { last: 8 }).catch(() => []) : Promise.resolve([]));
  return h("div", { className: "mo" }, [
    started ? slot(saved("events") || getFixtureEvents(fx.fixture.id), (rows) => timelineCard(rows, fx)) : null,
    started ? slot(saved("statistics") || getFixtureStatistics(fx.fixture.id), statsCard) : null,
    started ? slot(saved("events") || getFixtureEvents(fx.fixture.id), (rows) => eventsCard(rows, fx)) : null,
    slot(Promise.all([teamRows(home), teamRows(away)]), ([a, b]) => {
      const rows = [formRow(home, a, fx.fixture?.date), formRow(away, b, fx.fixture?.date)].filter(Boolean);
      return rows.length ? card("Form", h("div", { className: "mo-form-row mo-form-head" }, [h("span"), h("span"), text("span", {}, "Goals"), text("span", {}, "Against"), text("span", {}, "Wins")]), ...rows) : null;
    }),
  ]);
}

// Past meetings as one proportional bar: home wins, draws, away wins.
export function h2hBar(homeWins, draws, awayWins) {
  const total = homeWins + draws + awayWins;
  return total ? h("div", { className: "mo-h2h", role: "img", "aria-label": `${homeWins} home wins, ${draws} draws, ${awayWins} away wins` },
    [["home", homeWins], ["draw", draws], ["away", awayWins]].map(([kind, n]) => h("span", { className: kind, style: { flexGrow: String(n) } }, Math.round((n / total) * 100) + "%"))) : null;
}
