// Server-side prediction jobs: record predictions for upcoming matches BEFORE
// kick-off, grade them afterwards, keep benchmark odds. Used by api/cron.js and
// the admin dashboard. The leading underscore keeps Vercel from exposing it.
//
// The numbers come only from our own statistical model (src/predictions/model.js). Older model
// versions (api/_models.js) are recorded beside it on the same matches, never shown, only compared.
// DeepSeek, when enabled, only writes a short plain-language note about numbers it
// is given; it never changes a probability. No third-party prediction service is read.
// The code lives in api/_jobs/; this file keeps the one import path the rest of the app uses.
export { footballStatus, makeBudget, clearMemo, football, rowsFromPredictions } from "./_jobs/football.js";
export { parseOdds, marketProbs, valueAnalysis } from "./_jobs/odds.js";
export { explain } from "./_jobs/notes.js";
export { runPredict, runComplete, runScheduledPredict, explainNothing } from "./_jobs/predict.js";
export { matchBackup, runGrade } from "./_jobs/grade.js";
export { runTallies } from "./_jobs/tallies.js";
export { runAiPredict } from "./_jobs/aiPredict.js";
export { runBlend } from "./_jobs/blend.js";
export { classifyError } from "./_errors.js";
