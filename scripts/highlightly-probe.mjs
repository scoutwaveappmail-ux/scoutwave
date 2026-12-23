// Checks your Highlightly key and shows how today's first match is read.
//   HIGHLIGHTLY_API_KEY=... node scripts/highlightly-probe.mjs [YYYY-MM-DD]
import { mapHighlightlyFixture } from "../api/_highlightly.js";

const key = String(process.env.HIGHLIGHTLY_API_KEY || "").trim();
if (!key) { console.error("Set HIGHLIGHTLY_API_KEY first."); process.exit(1); }
const day = process.argv[2] || new Date().toISOString().slice(0, 10);
const base = process.env.HIGHLIGHTLY_API_BASE || "https://soccer.highlightly.net";
const headers = { "x-rapidapi-key": key };
if (new URL(base).hostname.endsWith(".rapidapi.com")) headers["x-rapidapi-host"] = new URL(base).hostname;
const res = await fetch(`${base}/matches?date=${day}&limit=5`, { headers });
const body = await res.json().catch(() => null);
console.log("HTTP", res.status, "| requests left today:", res.headers.get("x-ratelimit-requests-remaining"), "| plan:", body?.plan?.tier);
console.log("First row:", JSON.stringify(body?.data?.[0] ?? body, null, 2));
if (body?.data?.[0]) console.log("Read as:", mapHighlightlyFixture(body.data[0]));
