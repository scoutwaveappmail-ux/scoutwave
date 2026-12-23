# Highlightly

## Set up
1. Get a key at https://highlightly.net/dashboard (free Basic plan: 100 requests a day).
2. Add `HIGHLIGHTLY_API_KEY` to the Vercel environment variables.
3. Check it: `HIGHLIGHTLY_API_KEY=... node scripts/highlightly-probe.mjs`
4. In `/mingt-t` -> Remote config -> Football data sources, switch it on/off or make it primary.

RapidAPI keys also need `HIGHLIGHTLY_API_BASE=https://football-highlights-api.p.rapidapi.com`.

## What it does
- Backup (or primary) source for day and live match lists. Its matches have no details, predictions or alerts.
- "Video highlights" links on the Summary tab of finished matches from the last 30 days. Matching is by team
  name, so a club spelled very differently by the two providers shows nothing.

## Limits
100 requests a day goes quickly: keep it as a backup on the free plan. A list costs 1 to 3 requests (live can
cost double just after midnight UTC). The clip limit (`HIGHLIGHTLY_CLIPS_PER_DAY`) is per server instance.
The free plan may hide some highlights and matches. Check Highlightly's terms before going live.
