// Which models the server records. The first is the one the app serves (the current model);
// the rest are older versions kept running on the same matches so they can be compared on
// identical data (Admin > Predictions). Recording a shadow costs no football API requests.
// The leading underscore keeps Vercel from exposing this file as a function.
import { env } from "./_admin.js";
import { MODEL_VERSION, predictFromTable } from "../src/predictions/model.js";
import { MODEL_VERSION as V3, predictFromMatches } from "../src/predictions/ratings.js";
import { MODEL_VERSION as V1, predictFromTable as predictV1 } from "../src/predictions/poisson-v1.js";

export const CURRENT = { model: MODEL_VERSION, predict: predictFromTable };
// ratings-v3 needs the season's finished matches (one extra football API call per competition); it is skipped
// when the budget is spent or PREDICT_RATINGS=0, and is never shown in the app until it wins the comparison.
export const SHADOWS = [{ model: V1, predict: predictV1 }, { model: V3, predict: predictFromMatches, needsMatches: true }];
export const ALL_MODELS = [CURRENT, ...SHADOWS];
// DeepSeek picks (api/_jobs/aiPredict.js) are not run like the models above, but they are shown when there is no
// statistical pick, and compared with the current model like the older versions.
export const AI_MODEL = "deepseek-v1";
export const SHADOW_NAMES = [...SHADOWS.map((m) => m.model), AI_MODEL];
export const ALL_NAMES = [...ALL_MODELS.map((m) => m.model), AI_MODEL];

// DeepSeek is the only predictor unless PREDICT_ENGINE=statistical brings the old models back.
export const deepseekOnly = () => String(env("PREDICT_ENGINE") || "").toLowerCase() !== "statistical";
export const servedNames = () => (deepseekOnly() ? [AI_MODEL] : ALL_NAMES);
