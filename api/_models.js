// Which models the server records. The first is the one the app serves (the current model);
// the rest are older versions kept running on the same matches so they can be compared on
// identical data (Admin > Predictions). Recording a shadow costs no football API requests.
// The leading underscore keeps Vercel from exposing this file as a function.
import { MODEL_VERSION, predictFromTable } from "../src/predictions/model.js";
import { MODEL_VERSION as V3, predictFromMatches } from "../src/predictions/ratings.js";
import { MODEL_VERSION as V4, predictFromHistory } from "../src/predictions/model-v4.js";
import { MODEL_VERSION as V1, predictFromTable as predictV1 } from "../src/predictions/poisson-v1.js";

export const CURRENT = { model: MODEL_VERSION, predict: predictFromTable };
// ratings-v3 needs the season's finished matches (one extra football API call per competition); it is skipped
// when the budget is spent or PREDICT_RATINGS=0, and is never shown in the app until it wins the comparison.
export const SHADOWS = [{ model: V1, predict: predictV1 }, { model: V3, predict: predictFromMatches, needsMatches: true }, { model: V4, predict: predictFromHistory, needsMatches: true, needsHistory: true }];
export const ALL_MODELS = [CURRENT, ...SHADOWS];
export const SHADOW_NAMES = SHADOWS.map((m) => m.model);
// DeepSeek's predictions (api/_jobs/aiPredict.js). When a match has one, it is the pick the app shows.
export const AI_MODEL = "deepseek-v1";
// The model's row after blending in the market and outside sources (api/_jobs/blend.js).
export const BLEND_MODEL = "blend-v1";
export const ALL_NAMES = [...ALL_MODELS.map((m) => m.model), AI_MODEL, BLEND_MODEL];
