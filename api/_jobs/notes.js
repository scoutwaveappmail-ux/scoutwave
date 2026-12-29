// Optional DeepSeek notes about numbers already computed.
import { env } from "../_admin.js";
import { classifyText, recordServiceError } from "../_errors.js";
import { football } from "./football.js";
import { clean } from "./odds.js";
import { words } from "./grade.js";


export async function explain(row) {
  const key = env("DEEPSEEK_API_KEY");
  if (!key) return null;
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
        model: env("DEEPSEEK_MODEL") || "deepseek-v4-pro",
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
    if (!res.ok || data?.error) { const why = classifyText(data?.error?.message || data?.error, res.status); recordServiceError("ai", why.kind, "notes", why.text, res.status); }
    const note = JSON.parse(data?.choices?.[0]?.message?.content || "{}").note;
    return typeof note === "string" && note.trim() ? note.replace(/\s+/g, " ").trim().slice(0, 300) : null;
  } catch { recordServiceError("ai", "network", "notes", "no answer from the AI service", null); return null; }
}
