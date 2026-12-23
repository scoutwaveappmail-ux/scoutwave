# GOAL API as a second football data source

**What it is for.** API-Football's free plan allows 100 requests a day. GOAL API (https://goal-api.com) has a free plan of
1,000 requests a day (Pro: 10,000, as listed by third-party directories; check your dashboard for your own limits), so it is used for the two lists that use most of the allowance: **matches for a day**
(Home, Leagues, date picker) and **live matches**. It is optional: without `GOAL_API_KEY` nothing changes.

## Set up
1. Create a key at https://goal-api.com/dashboard and add `GOAL_API_KEY` to the Vercel environment variables.
2. Check it: `GOAL_API_KEY=your_key node scripts/goal-probe.mjs` (add a date such as `2026-12-13` for a day with matches). It prints a real
   fixture row, tells you which fields the app found (kick-off time, teams, league, crests), and the requests left in your allowance.
3. Choose `GOAL_API_MODE` (default `fallback`):
   - `fallback`: GOAL answers only when API-Football can't (no key, daily limit reached, suspended, or an error).
   - `first`: GOAL answers day and live lists, and API-Football is asked only if GOAL has no answer (or an empty one). Saves API-Football's allowance for predictions and match details.
   - `off`: never used.
4. Admin > Overview shows a "GOAL API" line with the mode. Admin > Usage and Service errors list its requests and problems under the source `goal`.

## What it serves, and what it does not
Served from GOAL (translated into API-Football's shape, so no screen had to change): `fixtures?date=YYYY-MM-DD` and `fixtures?live=all`.
Everything else still comes from API-Football: standings, lineups, events, statistics, head to head, a team's matches, a league's matches,
search, players, injuries, transfers, predictions. GOAL ids are a different id space, so those cannot be asked for a GOAL match.

A match that came from GOAL:
- shows its scores, minute, league and teams, and opens its match page from the list it was in;
- has no lineups, events, statistics, head to head or prediction (the app never sends its id to API-Football: ids above 2,000,000,000 are GOAL's);
- cannot be a favourite across providers (a club followed through API-Football will not match the same club's GOAL id).

## Safety
- The key stays on the server. It is sent as `Authorization: Bearer <key>` and never reaches the browser.
- The app stops asking GOAL when its rate-limit header says 5 or fewer requests are left, after a 429 (it honours `Retry-After`), and for 30 minutes after a rejected key.
- If GOAL fails too, the visitor gets the same answer as before (the "limit reached" message); no new kind of error.
- GOAL gets 5 seconds in total per request (`GOAL_API_TIMEOUT_MS` to change), shared by all its pages; a day that could not be read in full is not served half-done.
- Answers carry the header `X-Data-Source: goal` and are cached 30 s (live) to 2 minutes (a day).

## Checked against GOAL's official endpoint reference
Re-read against the SDK specification (`ENDPOINTS.md` in GOAL's SDK repositories): base URL, Bearer-only auth, the `{ success, data, pagination }` envelope,
`GET /fixtures/date/{date}` and `GET /fixtures/live` (up to 100 rows a page), the two error shapes (`message` or `error`, always `code`), the
`X-RateLimit-*` headers (reset in unix seconds), `Retry-After` on 429, and `402 PLAN_UPGRADE_REQUIRED` for something not on your plan. A 402 stops only that
kind of request (for example live matches) for six hours; day lists keep working. The match clock fields (`matchMinute`, `matchElapsed`, `matchExtra`,
`matchPeriod`) are read as documented; the legacy `matchLive` flag is ignored on purpose (GOAL says it stays on for matches finished hours ago).

## Known gap: field names
GOAL documents the names of the scores, team names, status and clock, but **not** the names for kick-off time, league, team ids or crests
("rows are provider-shaped"). `api/_goalMap.js` looks for those under several likely names. The probe tells you if any is missing; if so, add the
real name to the list at the top of `kickoffOf`, `teamOf` or `leagueOf` (one line), and run `npm test`.

## Not used (yet)
GOAL also offers standings, lineups, events, statistics, odds, its own predictions, **video highlights** (`/videos/match/{id}`, `/videos/recent`), news,
**webhooks** (`goal.scored`, `match.finished`, ... signed with a Stripe-style `X-Goal-Signature`) and a **WebSocket** for live matches. None is wired in because
their row shapes are not published and the ids differ from API-Football's. `node scripts/goal-probe.mjs --all --save` samples them (about 13 requests) and writes
`docs/goal-sample.json`; send me that file and the next one can be built on real data. Good candidates: video highlights on the match page, and goal alerts from a
webhook instead of polling.
