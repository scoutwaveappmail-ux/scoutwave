// Checks your KickoffAPI key and shows how today's first match is read.
import { mapKickoffFixture } from "../api/_kickoff.js";

const key = String(process.env.KICKOFF_API_KEY || "").trim();
if (!key) { console.error("Set KICKOFF_API_KEY first."); process.exit(1); }
const day = new Date().toISOString().slice(0, 10);
const res = await fetch(`https://api.kickoffapi.com/api/v2/fixtures?date=${day}&limit=5`, { headers: { "x-api-key": key } });
const body = await res.json().catch(() => null);
console.log("HTTP", res.status, "· requests left today:", res.headers.get("x-ratelimit-daily-remaining"));
if (!res.ok) { console.error(body); process.exit(1); }
console.log("Raw row:", body.data?.[0]);
console.log("Read as:", body.data?.[0] ? mapKickoffFixture(body.data[0]) : "no matches today");
