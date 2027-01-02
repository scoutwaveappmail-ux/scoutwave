// Scheduled jobs (see "crons" in vercel.json). Vercel calls this with
//   Authorization: Bearer <CRON_SECRET>
// so set CRON_SECRET in the Vercel environment variables. Nobody else can run it.
//   /api/cron?task=predict   record predictions for the next 3 days (PREDICT_DAYS)
//   /api/cron?task=ai        DeepSeek predicts every listed match not yet predicted
//   /api/cron?task=grade     grade matches that have finished
//   /api/cron?task=blend     blend the model with market odds and outside tips for matches kicking off soon
//   /api/cron?task=all       grade, predict, then blend
import { HttpError, safeEqual, env } from "./_admin.js";
import { runScheduledPredict, runGrade, runAiPredict, runTallies, runBlend } from "./_predict.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const secret = env("CRON_SECRET");
  if (secret.length < 16) { console.error("Scheduled jobs are off: the job secret is missing or too short."); return res.status(401).json({ error: "Unauthorized" }); }
  const header = String(req.headers?.authorization || "");
  if (!safeEqual(header.startsWith("Bearer ") ? header.slice(7) : "", secret)) return res.status(401).json({ error: "Unauthorized" });
  const task = String(req.query?.task || "all");
  if (!["ai", "predict", "grade", "blend", "all"].includes(task)) return res.status(400).json({ error: "Unknown task" });
  try {
    const out = [], started = Date.now();
    let failed = null; // one job failing must not stop the other
    for (const [name, run] of [["grade", runGrade], ["ai", runAiPredict], ["predict", runScheduledPredict], ["blend", runBlend]]) {
      // "all" leaves out DeepSeek, which needs a whole 60-second run to itself.
      if (task !== name && !(task === "all" && name !== "ai")) continue;
      try { out.push(await run()); } catch (e) { failed ||= e; console.error("cron", name, "failed:", e?.message || e); }
    }
    // Corners and cards go on after the predictions exist. An extra: its failure never fails the run.
    if (task !== "ai" && Date.now() - started < 240000) {
      try { out.push(await runTallies({ deadline: started + 270000 })); } catch (e) { console.error("cron tallies failed:", e?.message || e); }
    }
    if (failed) throw failed;
    console.log("cron", JSON.stringify(out));
    return res.status(200).json({ ok: true, results: out });
  } catch (error) {
    if (error instanceof HttpError) return res.status(error.status >= 500 ? 500 : error.status).json({ error: error.message });
    console.error("cron failed:", error?.message || error);
    return res.status(500).json({ error: "Job failed. See the function logs." });
  }
}
