import assert from "node:assert/strict";
import { runGrade } from "../api/_jobs/grade.js";

process.env.SUPABASE_URL = "https://x.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "k";
process.env.SCOUTWAVE_FOOTBALL_API_KEY = "k";
const now = Date.parse("2026-12-29T12:00:00Z");
const row = (id, kickoff) => ({ fixture_id: id, model: "poisson-v2", kickoff, home_name: "A", away_name: "B", probs: {}, matrix: [] });
const asked = [], voided = [];
globalThis.fetch = async (url, options) => {
  const u = String(url);
  if (options?.method === "PATCH" && String(options.body).includes('"void"')) voided.push(u);
  asked.push(u);
  const reply = (body) => new Response(JSON.stringify(body), { status: 200 });
  if (u.endsWith("/status")) return reply({ response: { requests: { current: 0, limit_day: 100 }, subscription: { plan: "Free" } } });
  if (u.includes("api-sports.io")) return reply({ errors: [], response: [] });
  if (u.includes("/rest/v1/predictions?status=eq.pending")) return reply([row(1, "2026-12-28T15:00:00Z"), row(2, "2026-11-04T15:00:00Z")]);
  return reply([]);
};
await runGrade({ now });
const api = asked.filter((u) => u.includes("api-sports.io/fixtures"));
assert.ok(!api.some((u) => u.includes("ids=")), "a free plan is never asked by id");
assert.ok(api.some((u) => u.includes("date=2026-12-28")), "yesterday is read by date");
assert.ok(!api.some((u) => u.includes("date=2026-11-04")), "an out-of-window date is not requested");
assert.ok(asked.some((u) => u.includes("order=kickoff.desc")), "newest matches are graded first");
console.log("ok  grading on a free plan uses dates, not ids");
assert.equal(voided.length, 1); assert.ok(voided[0].includes("fixture_id=eq.2&"), "only the match too old to look up");
console.log("ok  a free plan leaves out a match it can never look up, after two weeks");
