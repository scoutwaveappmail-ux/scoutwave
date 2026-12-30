// Usage: node scripts/backtest.mjs fixtures.json   (a saved API-Football /fixtures answer, one competition)
import { readFileSync, writeFileSync } from "node:fs";
import { matchesFrom, predictFromMatches } from "../src/predictions/ratings.js";
import { buildFeatures } from "../src/predictions/features.js";
import { outcomeOf, brier1x2, logLoss1x2 } from "../src/predictions/metrics.js";

const file = JSON.parse(readFileSync(process.argv[2], "utf8"));
const matches = matchesFrom(file.response || file);
const lines = [], bins = Array.from({ length: 10 }, () => ({ n: 0, p: 0, hit: 0 }));
let n = 0, brier = 0, loss = 0, exact = 0, top3 = 0;
for (const { match: m, features } of buildFeatures(matches)) {
  const before = matches.filter((x) => x.date + 3 * 3600000 <= m.date);
  const p = predictFromMatches({ homeId: m.home, awayId: m.away, matches: before, now: m.date });
  if (!p) continue;
  const result = outcomeOf(m.hg, m.ag), { home, draw, away } = p.exact;
  const probs = { home, draw, away };
  brier += brier1x2({ home, draw, away }, result); loss += logLoss1x2({ home, draw, away }, result); n++;
  exact += p.likelyScore.home === m.hg && p.likelyScore.away === m.ag ? 1 : 0;
  top3 += p.topScores.some((s) => s.home === m.hg && s.away === m.ag) ? 1 : 0;
  const top = Math.max(home, draw, away), bin = bins[Math.min(9, Math.floor(top * 10))];
  bin.n++; bin.p += top; bin.hit += probs[result] === top ? 1 : 0;
  const row = { date: new Date(m.date).toISOString(), home: m.home, away: m.away, ...features, pHome: home, pDraw: draw, pAway: away, result };
  if (!lines.length) lines.push(Object.keys(row).join(","));
  lines.push(Object.values(row).map((v) => v ?? "").join(","));
}
if (!n) throw new Error("Not enough finished matches to back-test (needs more than 20).");
const ece = bins.reduce((s, b) => s + Math.abs(b.hit - b.p), 0) / n;
writeFileSync("features.csv", lines.join("\n") + "\n");
console.log({ matches: n, logLoss: +(loss / n).toFixed(4), brier: +(brier / n).toFixed(4), calibrationError: +ece.toFixed(4), exactScore: +(exact / n).toFixed(4), top3Score: +(top3 / n).toFixed(4) });
