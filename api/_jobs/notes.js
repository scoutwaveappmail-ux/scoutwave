// Optional DeepSeek notes about numbers already computed.
import { env } from "../_admin.js";
import { classifyText, recordServiceError } from "../_errors.js";
import { football } from "./football.js";
import { clean } from "./odds.js";
import { words } from "./grade.js";


// Every reason a note is not written goes to the server log under one tag. Never log the key.
export const aiLog = (why) => console.log("[deepseek] " + why);

export async function explain(row) {
  const key = env("DEEPSEEK_API_KEY");
  if (!key) { aiLog("not called: DEEPSEEK_API_KEY is not set in this environment"); return null; }
  const p = row.prediction;
  const facts = {
    league: clean(row.league_name), home: clean(row.home_name), away: clean(row.away_name),
    winChancePercent: { home: p.probs.home, draw: p.probs.draw, away: p.probs.away },
    expectedGoals: p.xg, likeliestScore: `${p.likelyScore.home}-${p.likelyScore.away}`,
    over25Percent: p.over25, bothTeamsScorePercent: p.btts, confidence: p.confidence,
    recentForm: row.inputs?.form || null,
  };
  try {
    const res = await fetch("https://api.deepseek.com/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: env("DEEPSEEK_MODEL") || "deepseek-flash",
        thinking: { type: "disabled" },
        temperature: 0.2,
        max_tokens: 200,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: "You explain a football statistical forecast in one or two plain sentences, at most 45 words. Use ONLY the numbers in the data. Never invent injuries, line-ups, news or head-to-head facts. Do not mention odds, stakes or betting, and do not guarantee outcomes. Reply as JSON: {\"note\": \"...\"}." },
          { role: "user", content: JSON.stringify(facts) },
        ],
      }),
      signal: AbortSignal.timeout(20000),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || data?.error) { const why = classifyText(data?.error?.message || data?.error, res.status); await recordServiceError("ai", why.kind, "notes", why.text, res.status); aiLog(`fixture ${row.fixture_id}: request refused, HTTP ${res.status} (${why.kind}) ${why.text}`); }
    const note = JSON.parse(data?.choices?.[0]?.message?.content || "{}").note;
    if (res.ok && !data?.error && !(typeof note === "string" && note.trim())) aiLog(`fixture ${row.fixture_id}: answered without a note (finish_reason ${data?.choices?.[0]?.finish_reason || "unknown"})`);
    return typeof note === "string" && note.trim() ? note.replace(/\s+/g, " ").trim().slice(0, 300) : null;
  } catch (error) { aiLog(`fixture ${row.fixture_id}: no usable answer (${error?.name || "error"}: ${error?.message || "unknown"})`); await recordServiceError("ai", "network", "notes", "no answer from the AI service", null); return null; }
}
