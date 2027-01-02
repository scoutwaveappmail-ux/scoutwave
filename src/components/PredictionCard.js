import { isHighScoring } from "../predictions/matchType.js";
import { confidenceFor } from "../predictions/level.js";
import { liveFromScore, fitsScore, confidencePick } from "../predictions/metrics.js";
import { h, text } from "../utils/h.js";
import { pickLabel } from "../predictions/engine.js";
import { marksOf, markChips } from "./PredictionStrip.js";
import { matchTypes } from "../predictions/matchType.js";
import { marketView } from "../predictions/markets.js";
import { predictionLock } from "./PredictionLock.js";
import { kickoffTime } from "../utils/fixtures.js";

const CONFIDENCE = { high: "High confidence", medium: "Medium confidence", low: "Low confidence" };

function bar(probs, fx) {
  const seg = (key, label) => h("div", { className: "pred-seg pred-" + key + (probs[key] === Math.max(probs.home, probs.draw, probs.away) ? " pred-top" : ""), "aria-label": `${label} ${probs[key]} percent` }, [
    text("strong", { className: "mono" }, probs[key] + "%"),
    text("span", {}, label),
  ]);
  return h("div", { className: "pred-bar", role: "group", "aria-label": "Outcome probabilities" }, [
    seg("home", fx.teams?.home?.name || "Home"),
    seg("draw", "Draw"),
    seg("away", fx.teams?.away?.name || "Away"),
  ]);
}

// The safer pick, when the model rates one at 80% or more. Not every match has one, and the hit rate is tracked on its own.
function safeLine(prediction, fx) {
  const s = prediction.safe;
  if (!s || !fitsScore("safe", s.market, prediction.likelyScore)) return null;
  const home = fx.teams?.home?.name || "Home", away = fx.teams?.away?.name || "Away";
  const label = { "1x": `${home} or draw`, x2: `${away} or draw`, over15: "Over 1.5 goals", under35: "Under 3.5 goals" }[s.market];
  return label ? h("div", { className: "pred-safe" }, [text("span", { className: "eyebrow" }, "Safer pick"), text("strong", {}, label), text("span", { className: "pred-fact" }, s.prob + "% chance")]) : null;
}

const stat = (label, value, extra) => h("div", { className: "pred-stat" }, [text("span", {}, label), text("strong", { className: "mono" }, value), extra || null]);
const modelBadge = (label) => h("span", { className: "section-kicker pred-badge" }, [h("i", { "data-lucide": "activity" }), text("span", {}, label)]);
const ring = (pct) => h("span", { className: "pred-ring", "aria-hidden": "true", style: { "--pct": String(Math.round(pct)) } });

// Scoutwave Confidence: the model's chance for a market that agrees with the predicted score.
function confidenceTile(prediction, fx) {
  const c = confidencePick(prediction);
  if (!c) return null;
  const home = fx.teams?.home?.name || "Home", away = fx.teams?.away?.name || "Away";
  const label = {
    "winner:home": `${home} to win`, "winner:away": `${away} to win`,
    "dc:1X": `${home} or draw`, "dc:X2": `${away} or draw`, "dc:12": "No draw",
    "ou15:over": "Over 1.5 goals", "ou35:under": "Under 3.5 goals", "ou25:over": "Over 2.5 goals", "ou25:under": "Under 2.5 goals",
    "btts:yes": "Both teams score", "btts:no": "Not both teams score",
  }[c.market + ":" + c.key];
  return h("div", { className: "pred-stat pred-brand" }, [text("span", {}, "Scoutwave Confidence"), text("strong", { className: "mono" }, c.prob + "%"), text("small", {}, label), ring(c.prob)]);
}

const EYE = { backs: "Backs the pick", mixed: "Mixed signals", caution: "Caution: signals point elsewhere" };
const eyeLine = (eye, fx) => {
  if (!eye) return null;
  const name = (k) => (k === "draw" ? "level" : fx.teams?.[k]?.name || k);
  return h("div", { className: "pred-safe" }, [text("span", { className: "eyebrow" }, "Third Eye"), text("strong", {}, EYE[eye.verdict]),
    ...eye.checks.map((c) => text("span", { className: "pred-fact" }, c.label + ": " + name(c.leans)))]);
};

const section = (title, children, hint) => {
  const kids = children.filter(Boolean);
  return kids.length ? h("div", { className: "pred-section" }, [text("h3", {}, title), ...kids, hint ? text("p", { className: "pred-hint" }, hint) : null]) : null;
};

// One two-sided line: home value, what it measures, away value, and a bar split in the same proportion.
const versus = (label, home, away, unit = "") => {
  if (!Number.isFinite(home) || !Number.isFinite(away)) return null;
  const none = home + away === 0; // nothing to split: leave the track empty
  return h("div", { className: "pred-vs" }, [
    text("strong", {}, home + unit), text("span", {}, label), text("strong", {}, away + unit),
    h("div", { className: "pred-split", "aria-hidden": "true" }, none ? [] : [h("i", { className: "pred-home", style: { flexGrow: String(home && away ? home / (home + away) : 0.5) } }), h("i", { className: "pred-away", style: { flexGrow: String(home && away ? away / (home + away) : 0.5) } })]),
  ]);
};

// One yes/no chance, such as over 2.5 goals.
const meter = (label, pct) => (Number.isFinite(pct) ? h("div", { className: "pred-line" }, [
  text("span", {}, label), text("strong", {}, pct + "%"),
  h("div", { className: "pred-track", "aria-hidden": "true" }, [h("i", { style: { width: pct + "%" } })]),
]) : null);

const formRow = (name, letters) => h("div", { className: "pred-form" }, [
  text("span", {}, name),
  h("div", {}, letters.slice(-5).map((l) => text("b", { className: "pred-form-" + String(l).toLowerCase() }, l))),
]);

function compareSection(prediction, fx, form) {
  const d = prediction.drivers || {}, x = prediction.detail, xg = prediction.xg;
  const num = (v) => (v == null || v === "" ? NaN : Number(v));
  return section("Team comparison", [
    versus("Expected goals", Number(xg.home.toFixed(1)), Number(xg.away.toFixed(1))),
    versus("Goals scored per game", num(d.homeScoring), num(d.awayScoring)),
    versus("Goals conceded per game", num(d.homeConceding), num(d.awayConceding)),
    x ? versus("Clean sheet chance", x.cleanSheet.home, x.cleanSheet.away, "%") : null,
    x?.firstGoal ? versus("Scores first", x.firstGoal.home, x.firstGoal.away, "%") : null,
    form?.home?.length ? formRow(fx.teams?.home?.name || "Home", form.home) : null,
    form?.away?.length ? formRow(fx.teams?.away?.name || "Away", form.away) : null,
  ], "Per-game figures are the home side at home and the away side away.");
}

function goalsSection(prediction) {
  const x = prediction.detail;
  return section("Goals", [
    meter("Over 0.5 goals", x?.over05),
    meter("Over 1.5 goals", x?.over15),
    meter("Over 2.5 goals", prediction.over25),
    meter("Over 3.5 goals", x?.over35),
    meter("Both teams score", prediction.btts),
    x ? text("h4", {}, "Total goals in the match") : null,
    x ? h("div", { className: "pred-tiles pred-tiles-5" }, x.exactGoals.map((v, i) => stat(i === 4 ? "4+" : String(i), v + "%"))) : null,
  ]);
}

function timingSection(prediction) {
  const x = prediction.detail;
  if (!x?.halfGoal) return null;
  return section("When goals may come", [
    meter("A goal in the 1st half", x.halfGoal.first),
    meter("A goal in the 2nd half", x.halfGoal.second),
    ...(x.goalTiming || []).map((t) => meter("Minutes " + t.minutes, t.goal)),
  ], "Scoutwave goal-timing estimates follow a typical match pattern, not these teams\u2019 own timing.");
}

const liveBlock = (prediction, fx) => {
  const status = fx.fixture?.status;
  const l = liveFromScore(prediction.xg, fx.goals, status?.short, status?.elapsed);
  if (!l) return null;
  const home = fx.teams?.home?.name, away = fx.teams?.away?.name;
  return h("div", { className: "pred-stats" }, [
    stat("Live now (estimate)", `${home} ${l.home}%, draw ${l.draw}%, ${away} ${l.away}%`),
    stat("Likeliest final score", `${l.score.home} \u2013 ${l.score.away} (${l.scoreProb}% chance)`),
    stat("Another goal", l.moreGoal + "%"),
  ]);
};

// The full prediction for one match (match page).
export function PredictionCard(prediction, fx, form) {
  const { likelyScore, xg } = prediction;
  const d = prediction.drivers;
  return h("section", { className: "prediction-card-v2 card" }, [
    h("div", { className: "pred-head" }, [
      modelBadge("Scoutwave model"),
      text("span", { className: "pred-conf pred-conf-" + confidenceFor(prediction) }, CONFIDENCE[confidenceFor(prediction)]),
    ]),
    liveBlock(prediction, fx),
    h("div", { className: "pred-pick" }, [text("strong", {}, pickLabel(prediction, fx) + (prediction.pick === "draw" ? "" : " lean") + " (" + prediction.probs[prediction.pick] + "%)")]),
    bar(prediction.probs, fx),
    h("div", { className: "pred-marks", "aria-label": "Match type" }, matchTypes(prediction, fx).map((t) => text("span", { className: "pred-conf" }, t))),
    prediction.note ? text("p", { className: "pred-note" }, prediction.note) : null,
    safeLine(prediction, fx),
    eyeLine(prediction.thirdEye, fx),
    marksOf(prediction, fx).length ? h("div", { className: "pred-marks", "aria-label": "How the prediction did" }, markChips(marksOf(prediction, fx))) : null,
    section("Scoutwave analysis", prediction.research?.length ? [
      h("ul", { className: "pred-why" }, prediction.research.map((point) => text("li", {}, point))),
      prediction.sources?.length ? text("h4", {}, "Web sources") : null,
      prediction.sources?.length ? h("ul", { className: "pred-why" }, prediction.sources.map((s) => h("li", {}, [text("a", { href: s.url, target: "_blank", rel: "noopener noreferrer nofollow" }, s.title)]))) : null,
    ] : []),
    h("div", { className: "pred-tiles pred-score-tiles" }, [
      h("div", { className: "pred-stat" }, [
        text("span", {}, "Predicted score"), text("strong", { className: "mono" }, likelyScore.home + " - " + likelyScore.away),
        prediction.likelyScoreProb != null ? text("small", {}, "Exact score chance: " + Math.round(prediction.likelyScoreProb) + "%") : null,
        h("i", { "data-lucide": "stadium", "aria-hidden": "true" }),
      ]),
      confidenceTile(prediction, fx),
    ]),
    prediction.top5?.length ? section("Most likely scores", [h("div", { className: "pred-tiles pred-tiles-5" }, prediction.top5.map((t) => stat(t.home + " - " + t.away, t.p + "%")))]) : null,
    compareSection(prediction, fx, form),
    goalsSection(prediction),
    timingSection(prediction),
    !d ? null : section("Why", [
      h("ul", { className: "pred-why" }, [
        text("li", {}, `${fx.teams?.home?.name} score ${d.homeScoring} per home game; ${fx.teams?.away?.name} concede ${d.awayConceding} away.`),
        text("li", {}, `${fx.teams?.away?.name} score ${d.awayScoring} per away game; ${fx.teams?.home?.name} concede ${d.homeConceding} at home.`),
        text("li", {}, `League average: ${prediction.basis.leagueAvgHome} home goals and ${prediction.basis.leagueAvgAway} away goals per game.` + (prediction.basis.formUsed ? " Recent form is included." : "")),
        prediction.basis.gamesHome != null && prediction.basis.gamesAway != null ? text("li", {}, `Sample: ${prediction.basis.gamesHome} home and ${prediction.basis.gamesAway} away games.`) : null,
      ].filter(Boolean)),
    ]),
    text("p", { className: "pred-disclaimer" }, "Scoutwave predictions are estimates, not guarantees or betting advice."),
  ]);
}

// The match page when the pick is locked: what it would show, how sure the model is, and how to unlock it.
export function PredictionLockedCard(prediction, fx) {
  const conf = CONFIDENCE[prediction?.confidence];
  return h("section", { className: "prediction-card-v2 card pred-locked" }, [
    h("div", { className: "pred-head" }, [
      modelBadge("Scoutwave model"),
      conf ? text("span", { className: "pred-conf pred-conf-" + prediction.confidence }, conf) : null,
    ]),
    h("div", { className: "pred-locked-body" }, [
      h("div", { className: "pred-locked-lock", "aria-hidden": "true" }, [h("i", { "data-lucide": "lock" })]),
      text("strong", {}, "This pick is for Premium members"),
      text("p", {}, `Most likely result, win chances, likely score and expected goals for ${fx.teams?.home?.name || "the home side"} v ${fx.teams?.away?.name || "the away side"}.`),
    ]),
    predictionLock(prediction.fixtureId ?? fx.fixture?.id),
  ]);
}

// A compact row for the premium feed: the tip on top, the two teams around the kick-off time, and the three (or two)
// chances underneath. A locked match keeps the same shape with a lock in the middle; tapping it shows how to unlock.
const LEVEL = { high: 3, medium: 2, low: 1 };
// Initials sit behind the logo, so a logo that is missing or fails to load still shows which club it is.
const initials = (name) => String(name || "?").split(/\s+/).filter((w) => /^[\p{L}\p{N}]/u.test(w)).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
const crest = (team) => h("span", { className: team?.logo ? "pred-crest" : "pred-crest pred-crest-blank", "aria-hidden": "true", "data-initials": initials(team?.name) }, [
  team?.logo ? h("img", { src: team.logo, alt: "", width: 34, height: 34, loading: "lazy", decoding: "async" }) : null,
]);
const side = (team, fallback) => h("div", { className: "pred-team" }, [crest(team), text("span", {}, team?.name || fallback)]);
function confidenceMeter(level) {
  if (!CONFIDENCE[level]) return null;
  return h("span", { className: "pred-meter vt-conf pred-conf-" + level, role: "img", "aria-label": CONFIDENCE[level], title: CONFIDENCE[level] },
    [1, 2, 3].map((n) => h("i", { className: n <= LEVEL[level] ? "on" : "" })));
}

// Today's matches show only the time; any other day is named, so tomorrow's pick isn't read as today's.
function kickoffDay(date) {
  const d = new Date(date);
  return d.toDateString() === new Date().toDateString() ? "Today" : d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
}

// A banker is the safer pick when the model rates it 85% or more and the predicted score agrees. A chance, not a promise.
export const BANKER_MIN = 85;
export const isBanker = (p) => Boolean(p?.safe && p.safe.prob >= BANKER_MIN && fitsScore("safe", p.safe.market, p.likelyScore));
const BANKER_NAME = { "1x": "Home or draw", x2: "Away or draw", over15: "Over 1.5 goals", under35: "Under 3.5 goals" };

export const VIP_MARKETS = [{ id: "top", label: "Top picks" }, { id: "banker", label: "Banker" }, { id: "high", label: "High scoring" }, { id: "1x2", label: "Winner" }, { id: "ou25", label: "Goals" }, { id: "btts", label: "BTTS" }, { id: "ht", label: "Half time" }];

// The chances under a match and the one-line tip above it, for the chosen tab. Null when there is no number to show.
function tipFor(prediction, market) {
  if (market === "top") {
    const t = prediction.tip;
    return t ? { tip: t.tier === "score" ? "Correct score " + t.market : BANKER_NAME[t.market], chance: Math.round(t.prob * 100), options: [] } : null;
  }
  if (market === "high") return isHighScoring(prediction) ? { tip: "Over 2.5 goals", chance: Math.round(prediction.over25), options: [] } : null;
  if (market === "banker") return isBanker(prediction) ? { tip: BANKER_NAME[prediction.safe.market], chance: prediction.safe.prob, options: [] } : null;
  if (market === "1x2") {
    const p = prediction.probs;
    if (!p) return null;
    const safe = prediction.safe && fitsScore("safe", prediction.safe.market, prediction.likelyScore) ? prediction.safe : null, double = safe && { "1x": "Home or draw", x2: "Away or draw" }[safe.market];
    return {
      tip: double || { home: "Home win", draw: "Draw", away: "Away win" }[prediction.pick], chance: double ? safe.prob : p[prediction.pick],
      options: [["1", p.home, prediction.pick === "home"], ["X", p.draw, prediction.pick === "draw"], ["2", p.away, prediction.pick === "away"]],
    };
  }
  const view = marketView(prediction, market);
  if (!view) return null;
  const names = { ou25: { over: "Over 2.5 goals", under: "Under 2.5 goals" }, btts: { yes: "Both teams score", no: "Not both to score" }, ht: { 1: "Home leads at half time", X: "Level at half time", 2: "Away leads at half time" } }[market];
  return { tip: names[view.pick], chance: view.options.find((o) => o.key === view.pick).prob, options: view.options.map((o) => [o.label, o.prob, o.key === view.pick]) };
}

function lockButton(prediction, fx) {
  const actions = h("div", { className: "vt-unlock" }, [predictionLock(prediction.fixtureId ?? fx.fixture?.id)]);
  actions.hidden = true;
  const button = h("button", { type: "button", className: "vt-lock", "aria-expanded": "false", "aria-label": `Prediction locked: ${fx.teams?.home?.name} v ${fx.teams?.away?.name}. Show how to unlock`,
    onClick: (e) => { actions.hidden = !actions.hidden; e.currentTarget.setAttribute("aria-expanded", String(!actions.hidden)); } }, [h("i", { "data-lucide": "lock" })]);
  return { button, actions };
}

export function PredictionRow(prediction, fx, { locked = false, market = "1x2" } = {}) {
  const data = locked ? null : tipFor(prediction, market);
  const lock = locked ? lockButton(prediction, fx) : null;
  const score = !locked && Number.isFinite(prediction.likelyScore?.home) ? prediction.likelyScore : null;
  return h("article", { className: "vt-match " + (locked ? "locked" : "unlocked") }, [
    data ? h("div", { className: "vt-tip" }, [text("strong", {}, data.tip), text("span", {}, data.chance + "%")]) : null,
    confidenceMeter(confidenceFor(prediction)),
    h("div", { className: "pred-matchup" }, [
      side(fx.teams?.home, "Home"),
      h("div", { className: "vt-mid" }, [
        lock ? lock.button : score ? h("div", { className: "vt-score", title: "Predicted score" }, [text("strong", {}, score.home + " - " + score.away), text("small", {}, "predicted")]) : null,
        text("span", { className: "vt-when" }, kickoffDay(fx.fixture?.date) + ", " + kickoffTime(fx.fixture?.date)),
      ]),
      side(fx.teams?.away, "Away"),
    ]),
    data ? h("div", { className: "vt-odds" }, data.options.map(([label, pct, picked]) =>
      h("span", { className: picked ? "is-pick" : "" }, [text("b", {}, label), text("span", {}, pct + "%")]))) : locked ? null : text("p", { className: "vt-none" }, "Not ready for this match."),
    lock ? lock.actions : null,
  ]);
}
