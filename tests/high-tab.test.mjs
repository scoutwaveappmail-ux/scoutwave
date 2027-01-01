import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { VIP_MARKETS } from "../src/components/PredictionCard.js";

assert.ok(VIP_MARKETS.some((m) => m.id === "high"));
assert.match(readFileSync(new URL("../src/components/VipTipsScreen.js", import.meta.url), "utf8"), /isHighScoring\(i\.prediction\)/);
console.log("ok  VIP has a High scoring tab");
