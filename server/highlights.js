// GET /api/highlights?date=YYYY-MM-DD&home=...&away=... -> { clips: [] }. The Highlightly key stays on the server.
import { providerSettings } from "../api/_providers.js";
import { highlightlyClips } from "../api/_highlightly.js";

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const one = (v) => String(Array.isArray(v) ? v[0] : v || "").trim();
  const date = one(req.query?.date), home = one(req.query?.home), away = one(req.query?.away);
  const ms = Date.parse(date);
  // Only recent matches, so strangers can't spend the allowance on years of dates.
  const recent = ms <= Date.now() + 86400_000 && ms >= Date.now() - 30 * 86400_000;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !recent || !home || !away || home.length > 80 || away.length > 80) {
    return res.status(400).json({ error: "Bad request." });
  }
  const clips = (await providerSettings()).highlightly === false ? [] : await highlightlyClips(date, home, away);
  res.setHeader("Cache-Control", clips?.length ? "public, s-maxage=21600" : clips ? "public, s-maxage=3600" : "public, s-maxage=300");
  return res.status(200).json({ clips: clips || [] });
}
