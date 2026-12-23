# Football data sources and KickoffAPI

## Set up
1. Get a key at https://app.kickoffapi.com/portal/overview.
2. Add `KICKOFF_API_KEY` to the Vercel environment variables.
3. Test the key locally: `KICKOFF_API_KEY=... node scripts/kickoff-probe.mjs`
4. In `/mingt-t` -> Remote config -> Football data sources, switch providers on/off and choose the primary.

## What each source serves
- API-Football: everything.
- GOAL and KickoffAPI: day lists and live lists only. Their matches have their own ids, so they have no match
  details, predictions or push alerts.

Switching API-Football off also stops its calls from the prediction jobs, push alerts and SEO pages.

## Limits
KickoffAPI's free plan is 100 requests a day. Keep it as a backup on that plan, or raise `KICKOFF_LIVE_TTL`.
Check KickoffAPI's terms for any attribution requirement on your plan before going live.
