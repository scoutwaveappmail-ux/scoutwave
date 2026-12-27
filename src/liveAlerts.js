// Live-match feedback while the app is open: goal, half-time and full-time banners.
import { showToast } from "./toast.js";
import { isLive, isFinished } from "./utils/fixtures.js";

const seen = new Map();

// The first sighting only records a fixture: alerts need a change, so an old match never replays.
export function detectEvents(rows, { only = null } = {}) {
  const events = [];
  for (const fx of Array.isArray(rows) ? rows : []) {
    const id = fx?.fixture?.id;
    if (!id || (only && !only.includes(id))) continue;
    const status = fx.fixture?.status?.short || "";
    const gh = fx.goals?.home ?? 0, ga = fx.goals?.away ?? 0;
    const goals = gh + ga;
    const prev = seen.get(id);
    seen.set(id, { status, goals, gh, ga });
    if (!prev) continue;
    if (goals > prev.goals && (isLive(status) || isFinished(status))) events.push({ type: "goal", fx, side: gh > prev.gh && ga > prev.ga ? "both" : gh > prev.gh ? "home" : "away" });
    if (status !== prev.status) {
      if (status === "HT" && isLive(prev.status) && prev.status !== "HT") events.push({ type: "half", fx });
      else if (isFinished(status) && isLive(prev.status)) events.push({ type: "full", fx });
    }
  }
  return events;
}

export function resetLiveAlerts() {
  seen.clear();
}

const scoreLine = (fx) => `${fx.teams?.home?.name || "Home"} ${fx.goals?.home ?? 0}\u2013${fx.goals?.away ?? 0} ${fx.teams?.away?.name || "Away"}`;

export function observeFixtures(rows, options) {
  const events = detectEvents(rows, options);
  if (!events.length) return events;
  let goalShown = false;
  for (const event of events) {
    if (event.type === "goal") {
      if (!goalShown) { showToast("Goal! " + scoreLine(event.fx), "success", 4000); goalShown = true; }
    } else {
      showToast((event.type === "half" ? "Half time: " : "Full time: ") + scoreLine(event.fx), "default", 4000);
    }
  }
  return events;
}
