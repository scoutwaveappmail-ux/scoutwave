// The confidence label follows the strongest outcome's win chance. Without chances, the stored label is kept.
export function confidenceFor(prediction) {
  const p = prediction?.probs;
  const top = p ? Math.max(p.home, p.draw, p.away) : NaN;
  if (!Number.isFinite(top)) return prediction?.confidence || null;
  return top >= 65 ? "high" : top >= 50 ? "medium" : "low";
}
