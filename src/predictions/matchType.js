// Plain labels for a match, read from the stored percentages. Pure; no new estimate is made.
// The cut-offs are sensible choices, not fitted: check them against graded results.
export const HIGH_SCORING_MIN = 60; // over 2.5 goals chance, percent
export const isHighScoring = (p) => Number(p?.over25) >= HIGH_SCORING_MIN;

export function matchTypes(prediction, fx) {
  const out = [], { probs, over25 } = prediction || {};
  if (Number.isFinite(over25)) {
    if (over25 >= HIGH_SCORING_MIN) out.push("High scoring");
    else if (over25 <= 40) out.push("Low scoring");
  }
  if (Number.isFinite(probs?.home) && Number.isFinite(probs?.away)) {
    const [fav, dog] = probs.home >= probs.away ? ["home", "away"] : ["away", "home"];
    const name = (side) => fx?.teams?.[side]?.name || (side === "home" ? "Home" : "Away");
    if (probs[fav] >= 60) out.push("Strong favourite: " + name(fav));
    else if (probs[fav] >= 48) out.push("Likely winner: " + name(fav));
    else out.push("Open match");
    if (probs[fav] >= 45 && probs[dog] >= 25) out.push(`Upset chance: ${name(dog)} ${probs[dog]}%`);
  }
  return out;
}
