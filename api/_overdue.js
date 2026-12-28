// True when a match should have ended (or be under way) but its list doesn't show a result yet.
const DONE = new Set(["FT", "AET", "PEN", "PST", "CANC", "ABD", "AWD", "WO"]);
export const awaitingResult = (rows, now = Date.now()) => (rows || []).some((fx) => {
  const since = now - Date.parse(fx?.fixture?.date);
  return since >= 0 && since < 6 * 3600000 && !DONE.has(fx?.fixture?.status?.short);
});
