import { leaguePriority } from "../predictions/tiers.js";
import { h, text } from "../utils/h.js";
import { kickoffTime } from "../utils/fixtures.js";
import { listPredicted } from "../predictions/engine.js";
import { BET_TYPES, RISKS, MIN_GAMES, MAX_GAMES, ODDS_RANGE, buildSlip, buildDifferent, buildForTarget, strengthen, weakestIndex, swapPick, relaxSuggestion, summarise, refreshPicks, returnsFor, slipTier } from "../predictions/slip.js";
import { createSheet } from "./Sheet.js";
import { SkeletonRow } from "./Skeleton.js";
import { showToast } from "../toast.js";
import { safeMessage } from "../utils/errors.js";

// Build a betting slip from today's (or the next few days') predicted matches.
//   isVip            the generator is a Premium feature: anyone can set it up, building the slip needs Premium
//   onRequestUpgrade opens the Premium page
const POOL_FRESH_MS = 120_000, REFRESH_MS = 60_000, DAYS_AHEAD = 3, STAKES = [5, 10, 25, 50, 100], KEY = "scoutwave.slip.v1";
// The settings are remembered on this phone (never the slip itself, which depends on today's matches).
const loadSettings = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || "null"); return v && typeof v === "object" ? v : {}; } catch { return {}; } };
const saveSettings = (st) => { try { localStorage.setItem(KEY, JSON.stringify({ v: 2, leagues: [...st.leagues], games: st.games, risk: st.risk, day: st.day, types: [...st.types], minOdds: st.minOdds, stake: st.stake, mode: st.mode, target: st.target, minChance: st.minChance, spread: st.spread })); } catch { /* private mode: not remembered */ } };

// The predicted matches, from our own server (no football data service). Days are counted on this phone's clock.
// Resolves to { usable, leagues, counts }: the matches of the chosen day a slip can be built from, every league with a
// match that day (a locked match still names its league), and how many matches each day choice has.
const DAYS = [["today", "Today"], ["tomorrow", "Tomorrow"], ["all", "3 days"]];
const onDay = (fx, day) => day === "all" || new Date(fx.fixture.date).toDateString() === new Date(Date.now() + (day === "tomorrow" ? 864e5 : 0)).toDateString();
async function loadPool(day) {
  const ahead = (await listPredicted(DAYS_AHEAD)).filter(({ fx }) => Date.parse(fx.fixture.date) > Date.now());
  const items = ahead.filter(({ fx }) => onDay(fx, day));
  const leagues = new Map();
  for (const { fx } of items) if (fx.league?.id) leagues.set(fx.league.id, fx.league.name || "League");
  const counts = Object.fromEntries(DAYS.map(([id]) => [id, ahead.filter(({ fx }) => onDay(fx, id)).length]));
  // A locked teaser has no pick in it, so it can't be part of a slip.
  return { usable: items.filter(({ prediction }) => prediction && !prediction.locked && prediction.probs), leagues, counts };
}

const dayLabel = (iso) => {
  const d = new Date(iso), start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(d) - start(new Date())) / 864e5);
  return diff === 0 ? "Today" : diff === 1 ? "Tomorrow" : d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
};
// Initials sit behind the logo, so a missing or failed logo still shows which club it is.
const initials = (name) => String(name || "?").split(/\s+/).filter((w) => /^[\p{L}\p{N}]/u.test(w)).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
const crest = (team) => h("span", { className: "pred-crest", "aria-hidden": "true", "data-initials": initials(team?.name) }, [
  team?.logo ? h("img", { src: team.logo, alt: "", width: 28, height: 28, loading: "lazy", decoding: "async" }) : null,
]);
const fmt = (n) => n.toFixed(2);
// The Generate button's own sparkle icon.
const sparkles = () => h("svg", { viewBox: "0 0 24 24", width: "20", height: "20", "aria-hidden": "true" }, [h("path", { fill: "currentColor", d: "m14.04 9.137l-.886-3.099c-.332-1.16-1.976-1.16-2.308 0l-.885 3.099a1.2 1.2 0 0 1-.824.824l-3.099.885c-1.16.332-1.16 1.976 0 2.308l3.099.885a1.2 1.2 0 0 1 .824.824l.885 3.099c.332 1.16 1.976 1.16 2.308 0l.885-3.099a1.2 1.2 0 0 1 .824-.824l3.099-.885c1.16-.332 1.16-1.976 0-2.308l-3.099-.885a1.2 1.2 0 0 1-.824-.824m-8.143 7.37c-.289-.844-1.504-.844-1.792 0l-.025.087l-.297 1.188l-1.188.296c-.959.24-.96 1.603 0 1.843l1.188.297l.297 1.188c.24.959 1.602.959 1.842 0l.297-1.188l1.188-.297c.96-.24.96-1.603 0-1.843l-1.188-.296l-.297-1.188zM5 18.797a1 1 0 0 0 .204.202a1 1 0 0 0-.204.204a1 1 0 0 0-.203-.204A1 1 0 0 0 5 18.796m14.896-16.29c-.298-.871-1.585-.842-1.817.087l-.297 1.188l-1.188.297c-.959.24-.96 1.602 0 1.842l1.188.297l.297 1.188c.24.959 1.602.959 1.842 0l.297-1.188l1.188-.297c.96-.24.96-1.603 0-1.842l-1.188-.297l-.297-1.188zM19 4.797a1 1 0 0 0 .204.202a1 1 0 0 0-.204.204a1 1 0 0 0-.203-.204A1 1 0 0 0 19 4.796" })]);
// A thin chevron for the rows that open, and the slip bar.
const chevron = (up = false) => h("svg", { className: "slip-chevron", viewBox: "0 0 24 24", width: "20", height: "20", fill: "none", stroke: "currentColor", "stroke-width": "1.5", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }, [h("path", { d: up ? "m7 14.5 5-5 5 5" : "m9.5 7 5 5-5 5" })]);
const TARGET_STOPS = [2, 3, 5, 7, 10, 15, 20, 30, 50, 100];

// A slider that snaps to fixed stops, drawn as a line with a dot on each one.
function stepSlider(label, stops, onPick) {
  const input = h("input", { type: "range", className: "slip-steps-input", min: "0", max: String(stops.length - 1), step: "1", "aria-label": label, onInput: (e) => onPick(stops[Number(e.target.value)]) });
  const dots = stops.map(() => h("i", {}));
  const names = stops.map((n) => h("button", { type: "button", tabIndex: -1, onClick: () => onPick(n) }, String(n))); // tap a number to jump to it
  const value = text("output", { className: "slip-steps-value" }, "");
  const node = h("div", { className: "slip-steps" }, [
    h("div", { className: "slip-steps-rail" }, [h("div", { className: "slip-steps-dots", "aria-hidden": "true" }, dots), input]),
    h("div", { className: "slip-steps-names", "aria-hidden": "true" }, names),
  ]);
  // A value typed between two stops puts the handle on the nearest one.
  const set = (chosen) => {
    const at = stops.reduce((best, n, i) => (Math.abs(n - chosen) < Math.abs(stops[best] - chosen) ? i : best), 0);
    input.value = String(at);
    input.setAttribute("aria-valuetext", String(chosen));
    value.textContent = String(chosen);
    node.style?.setProperty?.("--pos", String(at / (stops.length - 1)));
    dots.forEach((d, i) => { d.className = i <= at ? "on" : ""; });
    names.forEach((el, i) => { el.className = stops[i] === chosen ? "on" : ""; });
  };
  return { node, set, value };
}

export function SlipGenerator({ isVip = false, onRequestUpgrade = () => {}, revealMs = 5000 } = {}) {
  const saved = loadSettings();
  const typeIds = BET_TYPES.map((t) => t.id);
  const state = {
    games: Number.isInteger(saved.games) && saved.games >= MIN_GAMES ? saved.games : 3,
    risk: RISKS[saved.risk] ? saved.risk : "safe",
    day: DAYS.some(([id]) => id === saved.day) ? saved.day : saved.todayOnly === true ? "today" : "all",
    leagues: new Set(Array.isArray(saved.leagues) ? saved.leagues.filter(Number.isFinite) : []),
    types: new Set(Array.isArray(saved.types) && saved.types.some((t) => typeIds.includes(t)) ? saved.types.filter((t) => typeIds.includes(t)) : typeIds),
    minOdds: Number.isFinite(saved.minOdds) && !(saved.v !== 2 && saved.minOdds === 1.2) ? Math.min(ODDS_RANGE.max, Math.max(ODDS_RANGE.min, saved.minOdds)) : ODDS_RANGE.default,
    stake: STAKES.includes(saved.stake) ? saved.stake : 10,
    mode: saved.mode === "target" ? "target" : "games", // build by number of games, or by target total odds
    target: Number.isFinite(saved.target) && saved.target >= 2 && saved.target <= 100 ? saved.target : 5,
    minChance: Number.isFinite(saved.minChance) && saved.minChance >= 0.35 && saved.minChance <= 0.85 ? saved.minChance : null, // null = the risk level's own floor
    spread: saved.spread === true,
  };
  let current = null; // the slip on screen: { picks, short }
  let usedRisk = null; // the style actually used, when the chosen one could not reach the odds
  const locked = new Set(); // "matchId|type|pick" of picks kept when the slip is rebuilt
  const rejected = new Set(); // match ids swapped away, so a swap doesn't bring them back
  const targetGames = () => Math.min(state.games, MAX_GAMES); // the target-odds search is too slow on a phone beyond this
  const pickKey = (c) => c.fixtureId + "|" + c.type + "|" + c.pick;
  const settings = () => ({ games: state.games, risk: state.risk, types: [...state.types], minOdds: state.minOdds, leagues: [...state.leagues], minChance: state.minChance, spread: state.spread, targetOdds: state.target, count: targetGames(), styled: true, jitter: 0.08 });
  const pools = new Map(); // todayOnly -> { at, promise } for the predicted matches; asked again after two minutes
  const poolFor = () => {
    const key = state.day, have = pools.get(key);
    if (have && Date.now() - have.at < POOL_FRESH_MS) return have.promise;
    const promise = loadPool(key).catch((e) => { if (pools.get(key)?.promise === promise) pools.delete(key); throw e; });
    pools.set(key, { at: Date.now(), promise });
    return promise;
  };
  let leaguesAsk = 0, buildAsk = 0; // numbered, so a slow older answer can't replace a newer one

  // ---- controls -------------------------------------------------------------------------------------------
  const gameStops = Array.from({ length: MAX_GAMES - MIN_GAMES + 1 }, (_, i) => MIN_GAMES + i);
  const gameSlider = stepSlider("Number of games", gameStops, (n) => { state.games = n; if (state.mode === "target") clearSlip(); paintControls(); });
  const gameInput = h("input", { type: "number", className: "slip-target-input", min: String(MIN_GAMES), step: "1", inputMode: "numeric", "aria-label": "Your own number of games, " + MIN_GAMES + " or more", onChange: (e) => { const v = Number(e.target.value); if (Number.isInteger(v) && v >= MIN_GAMES) { state.games = v; if (state.mode === "target") clearSlip(); } else showToast("Enter " + MIN_GAMES + " or more games"); paintControls(); } });
  const riskButtons = Object.entries(RISKS).map(([id, r]) => h("button", { type: "button", role: "radio", onClick: () => { state.risk = id; paintControls(); } }, r.label));
  const dayCounts = DAYS.map(() => text("small", {}, " "));
  const dayButtons = DAYS.map(([id, label], i) => h("button", { type: "button", role: "radio", "data-day": id, onClick: () => { if (state.day === id) return; state.day = id; state.leagues.clear(); clearSlip(); paintControls(); refreshLeagues(); } }, [text("strong", {}, label), dayCounts[i]]));
  const filterSummary = text("span", { className: "slip-filter-summary" }, "");
  let leagueChips = [];
  const leagueRow = h("div", { className: "slip-chips slip-wrap", role: "group", "aria-label": "Leagues" }, [h("span", { className: "slip-chips-note" }, "Loading leagues")]);
  const typeButtons = BET_TYPES.map((t) => h("button", { type: "button", className: "slip-chip", "aria-pressed": "true", onClick: () => { if (state.types.has(t.id)) { if (state.types.size > 1) state.types.delete(t.id); else showToast("Keep at least one bet type"); } else state.types.add(t.id); paintControls(); } }, t.label));
  const modeButtons = [["games", "Number of games"], ["target", "Target odds"]].map(([id, label]) => h("button", { type: "button", role: "radio", onClick: () => { if (state.mode !== id) { state.mode = id; clearSlip(); paintControls(); } } }, label));
  const targetSlider = stepSlider("Target total odds", TARGET_STOPS, (n) => { state.target = n; clearSlip(); paintControls(); });
  const targetInput = h("input", { type: "number", className: "slip-target-input", min: "2", max: "100", step: "0.5", inputMode: "decimal", "aria-label": "Your own total odds, 2 to 100", onChange: (e) => { const v = Number(e.target.value); if (v >= 2 && v <= 100) { state.target = v; clearSlip(); } else showToast("Enter total odds from 2 to 100"); paintControls(); } });
  const chanceValue = h("output", { className: "slip-chance-value" }, "Auto");
  const chanceSlider = h("input", { type: "range", className: "slip-range", min: "35", max: "85", step: "5", value: String(Math.round((state.minChance ?? RISKS[state.risk].minP) * 100)), "aria-label": "Minimum chance per pick", onInput: (e) => { state.minChance = Number(e.target.value) / 100; chanceValue.textContent = e.target.value + "%"; paintRange(e.target); }, onChange: () => saveSettings(state) });
  const chanceAuto = h("button", { type: "button", className: "slip-link", onClick: () => { state.minChance = null; paintControls(); } }, "Use the risk level's own");
  const spreadInput = h("input", { type: "checkbox", role: "switch", className: "slip-switch-input", "aria-label": "Spread bet types", onChange: (e) => { state.spread = e.target.checked; paintControls(); } });
  const gamesGroup = h("div", { className: "slip-group" }, [h("div", { className: "slip-steps-head" }, [text("h3", { className: "slip-label" }, "Number of games"), gameSlider.value]), gameSlider.node, gameInput]);
  const targetGroup = h("div", { className: "slip-group" }, [h("div", { className: "slip-steps-head" }, [text("h3", { className: "slip-label" }, "Target total odds"), targetSlider.value]), targetSlider.node, targetInput, text("p", { className: "slip-hint" }, "Finds the most likely slip close to these total odds, with your number of games (up to " + MAX_GAMES + ").")]);
  // Same look as the other range controls (value in the heading, numbers under the line), but with no dots on the line.
  const oddsValue = text("output", { className: "slip-steps-value" }, fmt(state.minOdds));
  const slider = h("input", { type: "range", className: "slip-steps-input", min: String(ODDS_RANGE.min), max: String(ODDS_RANGE.max), step: String(ODDS_RANGE.step), value: String(state.minOdds), "aria-label": "Minimum odds per match", onInput: (e) => { state.minOdds = Number(e.target.value); paintOdds(); }, onChange: () => saveSettings(state) });
  const oddsMarks = [0, 1, 2, 3, 4].map((i) => Number((ODDS_RANGE.min + (i * (ODDS_RANGE.max - ODDS_RANGE.min)) / 4).toFixed(2)));
  const oddsNames = oddsMarks.map((n) => h("button", { type: "button", tabIndex: -1, onClick: () => { state.minOdds = n; paintControls(); } }, n.toFixed(1))); // tap a number to jump to it
  const oddsSteps = h("div", { className: "slip-steps" }, [
    h("div", { className: "slip-steps-rail" }, [slider]),
    h("div", { className: "slip-steps-names slip-odds-names", "aria-hidden": "true" }, oddsNames),
  ]);
  const oddsGroup = h("div", { className: "slip-group" }, [h("div", { className: "slip-steps-head" }, [text("h3", { className: "slip-label" }, "Minimum odds per match"), oddsValue]), oddsSteps]);
  function paintOdds() {
    slider.value = String(state.minOdds);
    oddsValue.textContent = fmt(state.minOdds);
    oddsSteps.style?.setProperty?.("--pos", String((state.minOdds - ODDS_RANGE.min) / (ODDS_RANGE.max - ODDS_RANGE.min)));
    oddsNames.forEach((el, i) => { el.className = Math.abs(oddsMarks[i] - state.minOdds) < 0.001 ? "on" : ""; });
  }
  const buttonLabel = text("span", {}, "Generate slip");
  const busy = (on) => { button.disabled = on; button.classList[on ? "add" : "remove"]("is-loading"); buttonLabel.textContent = on ? "Generating\u2026" : "Generate slip"; };
  const button = h("button", { type: "button", className: "primary-button slip-generate", onClick: () => generate(false) }, [sparkles(), h("span", { className: "ios-spinner", "aria-hidden": "true" }, Array.from({ length: 8 }, () => h("i", {}))), buttonLabel]);
  const result = h("div", { className: "slip-result", "aria-live": "polite" });

  // The slip lives in a drawer. Closing it leaves a bar above the tabs that brings it back.
  let drawer = null;
  const barTitle = text("strong", {}, ""), barDetail = text("small", {}, "");
  const bar = h("button", { type: "button", className: "slip-bar", "aria-haspopup": "dialog", onClick: () => openDrawer() }, [h("span", { className: "slip-bar-icon" }, [sparkles()]), h("span", { className: "slip-bar-copy", "aria-live": "polite" }, [barTitle, barDetail]), chevron(true)]);
  bar.hidden = true;
  const setBar = (title, detail) => { barTitle.textContent = title; barDetail.textContent = detail; };
  function openDrawer() {
    if (drawer && !drawer.closed) return;
    const sheet = createSheet({ title: "Your slip", onClose: () => { if (drawer !== sheet) return; drawer = null; bar.hidden = !barTitle.textContent; } });
    drawer = sheet;
    sheet.el.classList.add("slip-drawer");
    sheet.setBody(result);
    bar.hidden = true;
  }

  // The filled part of a slider's track follows its value.
  const paintRange = (el) => el.style?.setProperty?.("--pos", String((Number(el.value) - Number(el.min)) / (Number(el.max) - Number(el.min))));

  function paintControls() {
    saveSettings(state);
    modeButtons.forEach((b, i) => { const on = ["games", "target"][i] === state.mode; b.className = on ? "active" : ""; b.setAttribute("aria-checked", String(on)); });
    targetInput.value = String(state.target); oddsGroup.hidden = state.mode === "target"; targetGroup.hidden = state.mode !== "target";
    targetSlider.set(state.target);
    const floor = state.minChance ?? RISKS[state.risk].minP;
    chanceSlider.value = String(Math.round(floor * 100)); chanceValue.textContent = state.minChance === null ? "Auto, " + Math.round(floor * 100) + "%" : Math.round(floor * 100) + "%";
    chanceAuto.hidden = state.minChance === null; paintRange(chanceSlider); paintOdds(); spreadInput.checked = state.spread;
    gameSlider.set(state.games); gameInput.value = String(state.games);
    riskButtons.forEach((b, i) => b.className = Object.keys(RISKS)[i] === state.risk ? "active" : "");
    riskButtons.forEach((b, i) => b.setAttribute("aria-checked", String(Object.keys(RISKS)[i] === state.risk)));
    dayButtons.forEach((b, i) => { const on = DAYS[i][0] === state.day; b.className = on ? "active" : ""; b.setAttribute("aria-checked", String(on)); });
    filterSummary.textContent = (state.leagues.size ? state.leagues.size + " leagues" : "All leagues") + ", " + state.types.size + " of " + BET_TYPES.length + " bet types";
    typeButtons.forEach((b, i) => b.setAttribute("aria-pressed", String(state.types.has(BET_TYPES[i].id))));
    for (const chip of leagueChips) chip.setAttribute("aria-pressed", String(chip.dataset.league === "all" ? state.leagues.size === 0 : state.leagues.has(Number(chip.dataset.league))));
  }

  function refreshLeagues() {
    const mine = ++leaguesAsk;
    leagueChips = [];
    leagueRow.replaceChildren(h("span", { className: "slip-chips-note" }, "Loading leagues"));
    poolFor().then(({ leagues, counts }) => {
      if (mine !== leaguesAsk) return; // the choice changed while this was loading
      DAYS.forEach(([id], i) => { dayCounts[i].textContent = counts[id] + (counts[id] === 1 ? " match" : " matches"); });
      const toggle = (id) => { if (state.leagues.has(id)) state.leagues.delete(id); else state.leagues.add(id); paintControls(); };
      if (!leagues.size) { leagueRow.replaceChildren(h("span", { className: "slip-chips-note" }, "No predicted matches yet for this period")); return; }
      leagueChips = [
        h("button", { type: "button", className: "slip-chip", "data-league": "all", onClick: () => { state.leagues.clear(); paintControls(); } }, "All leagues"),
        ...[...leagues].sort(([a, an], [b, bn]) => leaguePriority({ id: a, name: an }) - leaguePriority({ id: b, name: bn })).map(([id, name]) => h("button", { type: "button", className: "slip-chip", "data-league": String(id), onClick: () => toggle(id) }, name)),
      ];
      leagueRow.replaceChildren(...leagueChips);
      for (const id of [...state.leagues]) if (!leagues.has(id)) state.leagues.delete(id); // a remembered league with no match now
      paintControls();
    }).catch(() => { if (mine === leaguesAsk) leagueRow.replaceChildren(h("span", { className: "slip-chips-note" }, "Leagues couldn't be loaded"), h("button", { type: "button", className: "slip-link", onClick: refreshLeagues }, "Try again")); });
  }

  // ---- the slip ---------------------------------------------------------------------------------------------
  const currentPool = [];
  function clearSlip() {
    buildAsk++; current = null; currentPool.length = 0; locked.clear(); rejected.clear(); // a build still loading is dropped
    busy(false);
    result.replaceChildren();
    setBar("", ""); bar.hidden = true; drawer?.close(true);
  }
  function show(picks, wanted, target = null) { // target: { odds, hit } when the slip was built by target odds
    current = { picks, wanted, short: Math.max(0, wanted - picks.length), target };
    for (const k of [...locked]) if (!picks.some((c) => pickKey(c) === k)) locked.delete(k); // a lock only lasts while its pick is on the slip
    renderSlip();
  }

  // In target mode: why the target wasn't reached, and the one change most likely to reach it.
  function targetAdvice() {
    if (state.mode !== "target" || !current?.target || current.target.hit) return null;
    const order = Object.keys(RISKS), next = order[order.indexOf(state.risk) + 1];
    const label = state.minChance !== null ? "Use the risk level's own minimum chance" : next ? "Switch to " + RISKS[next].label : null;
    return h("div", { className: "slip-advice" }, [
      text("p", {}, current.picks.length >= MIN_GAMES ? "Closest is " + current.picks.length + " games at " + fmt(summarise(current.picks).totalOdds) + ". " + targetGames() + " games at " + fmt(state.target) + " can't be built with these settings." : "Nothing reaches about " + state.target + " with these settings."),
      label ? h("button", { type: "button", className: "slip-fix", onClick: () => { if (state.minChance !== null) state.minChance = null; else state.risk = next; paintControls(); generate(false); } }, [h("i", { "data-lucide": "zap", "aria-hidden": "true" }), text("span", {}, label + " and build again")]) : null,
    ]);
  }

  function suggestionButton() {
    if (state.day !== "all" && currentPool.length < state.games) return h("button", { type: "button", className: "slip-fix", onClick: () => { state.day = "all"; paintControls(); refreshLeagues(); generate(false); } }, [h("i", { "data-lucide": "zap", "aria-hidden": "true" }), text("span", {}, "Search all 3 days and build again")]);
    if (state.mode === "target") return null;
    const fix = relaxSuggestion(currentPool, { ...settings(), locked: (current?.picks || []).filter((c) => locked.has(pickKey(c))) });
    if (!fix) return null;
    return h("button", { type: "button", className: "slip-fix", onClick: () => {
      if ("minOdds" in fix.patch) { state.minOdds = fix.patch.minOdds; }
      if ("risk" in fix.patch) state.risk = fix.patch.risk;
      if ("types" in fix.patch) state.types = new Set(fix.patch.types);
      if ("minChance" in fix.patch) state.minChance = fix.patch.minChance;
      if ("leagues" in fix.patch) state.leagues = new Set(fix.patch.leagues);
      paintControls();
      generate(false);
    } }, [h("i", { "data-lucide": "zap", "aria-hidden": "true" }), text("span", {}, fix.label + " and build again")]);
  }

  function renderSlip() {
    const slip = summarise(current.picks);
    if (slip.picks.length < MIN_GAMES) {
      setBar("No slip fits those settings", "Tap to see what to change");
      result.replaceChildren(h("div", { className: "empty-state slip-empty" }, [
        text("strong", {}, "No slip fits those settings"),
        text("p", {}, state.mode === "target" ? "No slip reaches about " + state.target + " with these settings. Try a lower target, a riskier level or a lower minimum chance." : slip.picks.length
          ? "Only " + slip.picks.length + " pick matched."
          : currentPool.length ? "Nothing the model likes enough matches those settings." : "There are no predicted matches to build from yet. Try again after more matches are predicted, or pick another match day."),
        state.mode === "target" ? targetAdvice() : null,
        suggestionButton(),
      ].filter(Boolean)));
      return;
    }
    const tier = slipTier(slip.winChance);
    setBar("Your slip, " + slip.picks.length + " picks" + (slip.picks.some((c) => c.status) ? " (needs a check)" : ""), "Odds " + fmt(slip.totalOdds) + ", win chance " + (slip.winChance * 100).toFixed(1) + "%");
    const copy = () => {
      const lines = slip.picks.map((c, i) => `${i + 1}. ${c.fx.teams?.home?.name} v ${c.fx.teams?.away?.name} (${dayLabel(c.fx.fixture.date)} ${kickoffTime(c.fx.fixture.date)}): ${c.label} @ ${fmt(c.odds)}`);
      const body = [`Scoutwave slip, ${slip.picks.length} selections`, ...lines, `Total odds ${fmt(slip.totalOdds)} (model odds), win chance ${(slip.winChance * 100).toFixed(1)}%`].join("\n");
      (navigator.clipboard?.writeText(body) || Promise.reject()).then(() => showToast("Slip copied", "success"), () => showToast("Couldn't copy the slip"));
    };
    const lockedCount = slip.picks.filter((c) => locked.has(pickKey(c))).length;
    const swapOptions = () => ({ ...settings(), skip: rejected });
    const weak = weakestIndex(slip.picks);
    const stronger = weak >= 0 && state.mode !== "target" ? strengthen(currentPool, slip.picks, swapOptions()) : null; // null when no likelier pick exists
    const parts = [
      h("div", { className: "slip-head" }, [
        h("div", {}, [text("h2", {}, "Your slip"), text("span", { className: "muted-count" }, slip.picks.length + " selections" + (current.target?.hit ? ", aiming for " + fmt(state.target) : "") + (current.short ? " (" + current.short + " short of " + current.wanted + ")" : "") + (lockedCount ? ", " + lockedCount + " kept" : ""))]),
        h("div", { className: "slip-tools" }, [
          h("button", { type: "button", className: "slip-tool", "aria-label": lockedCount ? "Build another slip, keeping the locked picks" : "Build another slip", onClick: () => generate(true) }, [h("i", { "data-lucide": "refresh-cw" })]),
          h("button", { type: "button", className: "slip-tool", "aria-label": "Copy slip", onClick: copy }, [h("i", { "data-lucide": "copy" })]),
        ]),
      ]),
      h("section", { className: "slip-summary" }, [
        h("div", { className: "slip-figures" }, [
          h("div", {}, [text("span", {}, "Total odds"), text("strong", { className: "mono" }, fmt(slip.totalOdds))]),
          h("div", {}, [text("span", {}, "Slip win chance"), text("strong", { className: "mono slip-win" }, (slip.winChance * 100).toFixed(1) + "%")]),
        ]),
        text("div", { className: "slip-returns" }, state.stake + " staked returns " + fmt(returnsFor(state.stake, slip.totalOdds))),
        h("div", { className: "slip-stakes", role: "group", "aria-label": "Stake" }, STAKES.map((n) =>
          h("button", { type: "button", "aria-pressed": String(n === state.stake), onClick: () => { state.stake = n; saveSettings(state); renderSlip(); } }, String(n)))),
      ]),
      h("div", { className: "slip-tier slip-tier-" + tier.id }, [h("i", { "data-lucide": tier.id === "low" ? "triangle-alert" : "circle-check" }), text("span", {}, tier.label)]),
      state.mode === "target" && usedRisk ? text("p", { className: "slip-hint" }, "Your style can't reach " + fmt(state.target) + " with " + targetGames() + " games, so this slip uses " + (RISKS[usedRisk] ? RISKS[usedRisk].label + " picks." : "long shots with a low chance of winning.")) : null,
      current.short ? suggestionButton() : null,
      targetAdvice(),
      stronger ? h("button", { type: "button", className: "slip-fix", onClick: () => { const w = slip.picks[weak]; rejected.add(w.fixtureId); locked.delete(pickKey(w)); show(stronger.picks, current.wanted, current.target); } }, [h("i", { "data-lucide": "zap", "aria-hidden": "true" }), text("span", {}, "Strengthen slip: replace the weakest pick (" + Math.round(slip.picks[weak].p * 100) + "%)")]) : null,
      updatedAt ? text("p", { className: "slip-hint" }, "Updated " + kickoffTime(updatedAt.toISOString()) + ". Checks for changes every minute.") : null,
      slip.picks.some((c) => c.status) ? h("button", { type: "button", className: "slip-fix", onClick: () => { for (const c of slip.picks) if (c.status) { locked.delete(pickKey(c)); rejected.add(c.fixtureId); } else locked.add(pickKey(c)); generate(true); } }, [h("i", { "data-lucide": "refresh-cw", "aria-hidden": "true" }), text("span", {}, "Replace outdated picks")]) : null,
      h("div", { className: "slip-list" }, slip.picks.map((c, i) => {
        const on = locked.has(pickKey(c));
        return h("article", { className: "vip-card slip-pick" + (on ? " is-locked" : "") }, [
          c.status ? text("span", { className: "slip-weak" }, c.status === "started" ? "Kicked off" : "Prediction changed") : null,
          i === weak && stronger ? text("span", { className: "slip-weak" }, "Weakest pick") : null,
          h("div", { className: "slip-pick-top" }, [
            text("span", { className: "pred-league" }, c.fx.league?.name || ""),
            text("span", { className: "slip-when" }, dayLabel(c.fx.fixture.date) + " " + kickoffTime(c.fx.fixture.date)),
          ]),
          h("div", { className: "slip-pick-teams" }, [
            h("span", { className: "slip-team" }, [crest(c.fx.teams?.home), text("span", {}, c.fx.teams?.home?.name || "Home")]),
            h("span", { className: "slip-team" }, [crest(c.fx.teams?.away), text("span", {}, c.fx.teams?.away?.name || "Away")]),
          ]),
          h("div", { className: "slip-pick-bet" }, [
            h("div", {}, [text("strong", {}, c.label), text("span", { className: "pred-fact" }, Math.round(c.p * 100) + "% chance" + (c.xg ? ", expected goals " + c.xg : ""))]),
            text("span", { className: "slip-odds mono" }, fmt(c.odds)),
          ]),
          h("div", { className: "slip-pick-actions" }, [
            h("button", { type: "button", className: "slip-act" + (on ? " on" : ""), "aria-pressed": String(on), "aria-label": (on ? "Unlock " : "Keep ") + c.label, onClick: () => { if (on) locked.delete(pickKey(c)); else locked.add(pickKey(c)); renderSlip(); } }, [h("i", { "data-lucide": "lock", "aria-hidden": "true" }), text("span", {}, on ? "Kept" : "Keep")]),
            h("button", { type: "button", className: "slip-act", "aria-label": "Swap " + c.label + " for another match", onClick: () => {
              if (state.mode === "target") { // the replacement must keep the chosen number of games and total odds
                const next = buildForTarget(currentPool, { ...swapOptions(), count: current.picks.length, locked: current.picks.filter((_, j) => j !== i), skip: new Set([...rejected, c.fixtureId]) });
                if (next.picks.length !== current.picks.length || !next.hitTarget) { showToast("No other match keeps those odds"); return; }
                rejected.add(c.fixtureId); locked.delete(pickKey(c)); show(next.picks, current.wanted, { odds: next.targetOdds, hit: true }); return;
              }
              const swapped = swapPick(currentPool, current.picks, i, swapOptions());
              if (!swapped) { showToast("No other match fits these settings"); return; }
              rejected.add(c.fixtureId); locked.delete(pickKey(c)); show(swapped.picks, current.wanted);
            } }, [h("i", { "data-lucide": "refresh-cw", "aria-hidden": "true" }), text("span", {}, "Swap")]),
            slip.picks.length > MIN_GAMES ? h("button", { type: "button", className: "slip-act", "aria-label": "Remove " + c.label, onClick: () => { rejected.add(c.fixtureId); const left = current.picks.filter((_, j) => j !== i); show(left, left.length); } }, [h("i", { "data-lucide": "x", "aria-hidden": "true" }), text("span", {}, "Remove")]) : null,
          ]),
        ]);
      })),
      h("p", { className: "pred-footnote" }, [h("i", { "data-lucide": "info" }), text("span", {}, "Odds are Scoutwave model odds (the model's fair price with a 6% margin), not bookmaker prices, so check the real price before you bet. Win chance is the model's estimate. Estimates, not guarantees or betting advice.")]),
    ];
    result.replaceChildren(...parts.filter(Boolean));
  }

  // ---- live updates: while a slip is on screen it is checked against fresh predictions every minute -------------
  let timer = null, updatedAt = null, root = null;
  function watch() {
    clearTimeout(timer);
    timer = setTimeout(refresh, REFRESH_MS);
    timer?.unref?.();
  }
  async function refresh() {
    if (!current || root?.isConnected === false) return; // the screen was left
    if (globalThis.document?.hidden || button.disabled) return watch(); // a build in progress is not drawn over
    const mine = buildAsk;
    try {
      pools.delete(state.day);
      // A short minimum so the spinner is seen even when the matches are already loaded.
      const [{ usable: pool }] = await Promise.all([poolFor(), new Promise((resolve) => setTimeout(resolve, 300))]);
      if (mine !== buildAsk || !current || button.disabled) return;
      currentPool.splice(0, currentPool.length, ...pool);
      const picks = refreshPicks(currentPool, current.picks);
      for (const c of picks) if (c.status === "started") locked.delete(pickKey(c));
      current.picks = picks;
      updatedAt = new Date();
      renderSlip();
    } catch { /* offline: keep the slip and try again */ }
    watch();
  }

  async function generate(again) {
    if (!isVip) { onRequestUpgrade(); return; }
    const mine = ++buildAsk;
    busy(true);
    // From the form, the button's loader runs first and the drawer opens when the slip is ready.
    // A rebuild from inside the drawer stays quick.
    const inDrawer = !!drawer && !drawer.closed;
    bar.hidden = true;
    result.replaceChildren(SkeletonRow({ lines: 2 }), SkeletonRow({ lines: 2 }));
    // Not opened if the person has left the slip screen in the meantime; the bar is there when they return.
    const reveal = () => { if (inDrawer) return; if (root?.isConnected === false || root?.closest?.("[hidden]")) bar.hidden = false; else openDrawer(); };
    try {
      // The matches are often already loaded, so hold the loader long enough to be seen.
      const [{ usable: pool }] = await Promise.all([poolFor(), new Promise((resolve) => setTimeout(resolve, inDrawer ? 600 : revealMs))]);
      if (mine !== buildAsk) return; // the scope changed while this was loading
      currentPool.splice(0, currentPool.length, ...pool);
      if (!again) { locked.clear(); rejected.clear(); }
      updatedAt = new Date();
      const keep = (current?.picks || []).filter((c) => locked.has(pickKey(c)));
      const options = { ...settings(), locked: again ? keep : [], skip: again ? new Set(rejected) : new Set() };
      if (state.mode === "target") {
        let slip;
        if (again) { // a different slip: leave out the matches of the unkept picks on screen, if a slip can still be built without them
          const without = new Set([...options.skip, ...(current?.picks || []).filter((c) => !locked.has(pickKey(c))).map((c) => c.fixtureId)]);
          const other = buildForTarget(currentPool, { ...options, skip: without });
          slip = other.hitTarget ? other : buildForTarget(currentPool, options);
        } else slip = buildForTarget(currentPool, options);
        usedRisk = slip.usedRisk || null;
        show(slip.picks, targetGames(), { odds: slip.targetOdds, hit: slip.hitTarget });
      } else {
        const slip = again ? buildDifferent(currentPool, options, current?.picks || []) : buildSlip(currentPool, { ...options, jitter: 0.05 });
        show(slip.picks, Math.max(state.games, slip.picks.length));
      }
      reveal();
      watch();
    } catch (error) {
      if (mine !== buildAsk) return;
      setBar("Your slip couldn't be built", "Tap for details");
      result.replaceChildren(h("div", { className: "error-state", role: "alert" }, [text("p", {}, safeMessage(error, "Matches couldn't be loaded. Try again shortly."))]));
      reveal();
    } finally { if (mine === buildAsk) busy(false); }
  }

  const group = (title, body) => h("div", { className: "slip-group" }, [text("h3", { className: "slip-label" }, title), body]);
  // Each of these rows opens its controls in a drawer. The nodes are kept, so choices stay between openings.
  const optionRow = (title, summary, body) => {
    let sheet = null;
    const panel = h("div", { className: "slip-generator slip-sheet-body" }, [...body, h("button", { type: "button", className: "primary-button", onClick: () => sheet?.close() }, "Done")]);
    return h("button", { type: "button", className: "slip-advanced", "aria-haspopup": "dialog", onClick: () => { sheet = createSheet({ title }); sheet.setBody(panel); } }, [h("span", { className: "slip-today-copy" }, [text("strong", {}, title), summary]), chevron()]);
  };
  const leagueRowButton = optionRow("Leagues and bet types", filterSummary, [group("Leagues", leagueRow), group("Bet types", h("div", { className: "slip-chips slip-wrap" }, typeButtons))]);
  const advancedButton = optionRow("Advanced", text("span", { className: "slip-filter-summary" }, "Pick chance and bet type spread"), [

          group("Minimum chance per pick", h("div", { className: "slip-odds-row" }, [text("span", { className: "slip-bound" }, "35%"), chanceValue, text("span", { className: "slip-bound" }, "85%")])),
          chanceSlider,
          chanceAuto,
          h("label", { className: "slip-today" }, [h("span", { className: "slip-today-copy" }, [text("strong", {}, "Spread bet types"), text("small", {}, "Avoid a slip made of one kind of bet")]), spreadInput]),
  ]);
  paintControls();
  refreshLeagues();
  return (root = h("div", { className: "slip-generator" }, [
    isVip ? null : h("section", { className: "card slip-gate" }, [h("i", { "data-lucide": "lock" }), h("div", {}, [text("strong", {}, "Slip Generator is for Premium members"), text("p", {}, "Set it up as you like. Building the slip needs Premium."), h("button", { type: "button", className: "slip-gate-link", onClick: onRequestUpgrade }, "See Premium")])]),
    h("section", { className: "card slip-form" }, [
      group("Build by", h("div", { className: "seg slip-risk", role: "radiogroup", "aria-label": "Build by" }, modeButtons)),
      gamesGroup,
      targetGroup,
      group("Match day", h("div", { className: "seg slip-days", role: "radiogroup", "aria-label": "Match day" }, dayButtons)),
      group("Risk level", h("div", { className: "seg slip-risk", role: "radiogroup", "aria-label": "Risk level" }, riskButtons)),
      leagueRowButton,
      oddsGroup,
      advancedButton,
      button,
    ]),
    bar,
  ]));
}
