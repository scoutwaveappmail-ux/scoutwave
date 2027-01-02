// Job: blend the model with the bookmaker market and outside sources, shortly before kick-off. Stored as its own
// model ("blend-v1") so it is graded beside the others and never overwrites what was already recorded.
// No football API requests: it reads only what is in the database.
import { env, sb } from "../_admin.js";
import { q } from "../_query.js";
import { BLEND_MODEL } from "../_models.js";
import { pool, poolBinary, reweightMatrix, probsOf, normalise } from "../../src/predictions/blend.js";
import { fromMatrix } from "../../src/predictions/model-v4.js";
import { brier1x2, logLoss1x2, outcomeOf } from "../../src/predictions/metrics.js";
import { stampHalf } from "../_halves.js";

const HOUR = 3600000;
const BASES = ["ratings-v4", "poisson-v2"]; // the first one recorded for a match is blended
const num = (name, fallback) => (env(name) !== "" && Number.isFinite(Number(env(name))) ? Number(env(name)) : fallback);
const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

// Weight per outside source. A new one starts small; after MIN graded matches its weight follows how its log loss
// compares with the model's on the same matches, and drops to zero if it is clearly worse.
export function sourceWeights(history, { start = 0.05, min = 100 } = {}) {
  const out = {};
  for (const [source, list] of Object.entries(history)) {
    out[source] = list.length < min ? start : Math.max(0, Math.min(0.3, start + 5 * (avg(list.map((x) => x.model)) - avg(list.map((x) => x.theirs)))));
  }
  return out;
}

// base: a predictions row. tips: its benchmark rows. Returns the blended row, or null when there is nothing to add.
export function blendRow(base, tips, weights = {}, { marketWeight = 0.85, scoreWeight = 0, now = Date.now() } = {}) {
  const market = tips.find((t) => t.source === "market" && normalise(t.probs));
  const outside = tips.filter((t) => t.source !== "market" && (weights[t.source] ?? 0.05) > 0);
  const voters = outside.filter((t) => normalise(t.probs));
  if (!market && !voters.length) return null;
  // Outside sites together never get more than 40%, so twenty copies of one opinion can't outvote the market.
  const raw = voters.map((t) => weights[t.source] ?? 0.05), rawTotal = raw.reduce((a, b) => a + b, 0);
  const shrink = rawTotal > 0.4 ? 0.4 / rawTotal : 1;
  const rest = 1 - rawTotal * shrink;
  const entries = [
    { probs: base.probs, over: base.probs.over25, weight: rest * (market ? 1 - marketWeight : 1) },
    ...(market ? [{ probs: market.probs, over: market.probs.over25, weight: rest * marketWeight }] : []),
    ...voters.map((t, i) => ({ probs: t.probs, over: t.probs.over25, weight: raw[i] * shrink })),
  ];
  let grid = reweightMatrix(base.matrix, pool(entries), poolBinary(entries.map((e) => ({ p: e.over, weight: e.weight }))));
  // Optional (off by default, not backtested): move some weight to the scores the sites tipped first.
  const picks = outside.map((t) => t.top_scores?.[0]?.split("-").map(Number)).filter((s) => s && grid[s[0]]?.[s[1]] !== undefined);
  if (scoreWeight > 0 && picks.length) {
    grid = grid.map((row) => row.map((p) => p * (1 - scoreWeight)));
    for (const [h, a] of picks) grid[h][a] += scoreWeight / picks.length;
  }
  const prediction = fromMatrix(grid, {
    model: BLEND_MODEL, xg: base.prediction?.xg, basis: { ...base.prediction?.basis, base: base.model, sources: tips.map((t) => t.source) },
    drivers: base.prediction?.drivers, confidence: (p) => (p >= 60 ? "high" : p >= 45 ? "medium" : "low"),
  });
  const { matrix, exact, ...shown } = prediction;
  const { fixture_id, kickoff, league_id, league_name, season, home_id, home_name, away_id, away_name } = base;
  return {
    fixture_id, kickoff, league_id, league_name, season, home_id, home_name, away_id, away_name, model: BLEND_MODEL, made_at: new Date(now).toISOString(),
    prediction: { ...shown, fixtureId: Number(fixture_id) }, matrix, probs: exact, inputs: { base: base.model, sources: tips.map((t) => t.source) },
  };
}

async function pages(path, max = 20000) {
  const out = [];
  for (let offset = 0; offset < max; offset += 1000) {
    const page = (await sb(`${path}&limit=1000&offset=${q.int(offset)}`)) || [];
    out.push(...page);
    if (page.length < 1000) break;
  }
  return out;
}

// Each outside source against the base model on the matches it has covered.
async function learnedWeights() {
  const tips = await pages(`/rest/v1/prediction_benchmarks?late=eq.false&source=neq.market&source=not.like.ht:*&select=fixture_id,source,probs&order=made_at.desc,fixture_id.asc,source.asc`, 5000);
  const ids = [...new Set(tips.map((t) => Number(t.fixture_id)))], graded = new Map();
  for (let i = 0; i < ids.length; i += 150) {
    const rows = (await sb(`/rest/v1/predictions?status=eq.graded&model=in.(${q.words(BASES)})&fixture_id=in.(${q.ints(ids.slice(i, i + 150))})&select=fixture_id,model,probs,home_goals,away_goals`)) || [];
    for (const r of rows) if (!graded.has(Number(r.fixture_id)) || r.model === BASES[0]) graded.set(Number(r.fixture_id), r);
  }
  const history = {};
  for (const t of tips) {
    const r = graded.get(Number(t.fixture_id)), p = normalise(t.probs);
    if (!r || !p) continue;
    const o = outcomeOf(r.home_goals, r.away_goals);
    (history[t.source] ||= []).push({ model: logLoss1x2(r.probs, o), theirs: logLoss1x2(p, o), brier: brier1x2(p, o) });
  }
  return sourceWeights(history);
}

export async function runBlend({ now = Date.now() } = {}) {
  const summary = { job: "blend", model: BLEND_MODEL, candidates: 0, blended: 0 };
  // Only matches close to kick-off, so late-arriving tips and odds are in. The first blend of a match is final.
  const until = now + num("BLEND_WINDOW_HOURS", 12) * HOUR;
  const rows = await pages(`/rest/v1/predictions?model=in.(${q.words([...BASES, BLEND_MODEL])})&status=eq.pending&kickoff=gte.${q.iso(now + 10 * 60000)}&kickoff=lt.${q.iso(until)}&select=fixture_id,model,kickoff,league_id,league_name,season,home_id,home_name,away_id,away_name,prediction,matrix,probs&order=fixture_id.asc,model.asc`);
  const done = new Set(rows.filter((r) => r.model === BLEND_MODEL).map((r) => Number(r.fixture_id))), base = new Map();
  for (const r of rows) {
    const id = Number(r.fixture_id);
    if (r.model === BLEND_MODEL || done.has(id) || !r.matrix) continue;
    if (!base.has(id) || r.model === BASES[0]) base.set(id, r);
  }
  summary.candidates = base.size;
  if (!base.size) return summary;
  const ids = [...base.keys()], tips = [];
  for (let i = 0; i < ids.length; i += 100) tips.push(...await pages(`/rest/v1/prediction_benchmarks?late=eq.false&source=not.like.ht:*&fixture_id=in.(${q.ints(ids.slice(i, i + 100))})&select=fixture_id,source,probs,top_scores&order=fixture_id.asc,source.asc`));
  if (!tips.length) return summary;
  const weights = await learnedWeights();
  const options = { marketWeight: Math.max(0, Math.min(1, num("BLEND_MARKET_WEIGHT", 0.85))), scoreWeight: Math.max(0, Math.min(0.3, num("BLEND_SCORE_WEIGHT", 0))), now };
  const made = [...base].map(([id, row]) => blendRow(row, tips.filter((t) => Number(t.fixture_id) === id), weights, options)).filter(Boolean);
  await stampHalf(made);
  for (let i = 0; i < made.length; i += 100) {
    await sb("/rest/v1/predictions?on_conflict=fixture_id,model", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=minimal" }, body: made.slice(i, i + 100) });
  }
  summary.blended = made.length;
  return summary;
}
