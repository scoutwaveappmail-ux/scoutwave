# Predictions: how Scoutwave's own model works, and how to switch it on

Scoutwave does **not** use API-Football's predictions (the endpoint is removed from the
client and from the `api/football.js` allow-list). Predictions come from our own model in
`src/predictions/`.

## Setup checklist (do these in order)
1. **Database.** Supabase SQL editor: run `supabase/migrations/002_entitlements.sql` (if not run) and `004_predictions.sql`.
2. **Keys** (Vercel environment variables): `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SCOUTWAVE_FOOTBALL_API_KEY`, `CRON_SECRET` (16+ random characters), `SITE_URL` (your https address). Optional: `PREDICT_LEAGUES` (limit to some competitions), `PREDICT_ODDS=1` (benchmark against a bookmaker), `DEEPSEEK_API_KEY` (wording, and picks for matches the model cannot cover).
3. **Check it is connected.** Admin > Overview shows "Server-side prediction tracking" green. In Admin > Predictions press *Record predictions now*; matches for today and tomorrow should appear as pending.
4. **Let it run for a week.** The 06:00 UTC job records, the 04:30 UTC job grades. Admin > Predictions shows winner accuracy, over/under, calibration and the safer-pick figure. Nothing is public until `PREDICT_MIN_PUBLISH` (200) matches are graded.
5. **Switch the app on.** Admin > Remote config: turn on *Predictions*. If you sell Premium, also turn on *Account Premium and coins* so the server enforces the lock.
6. **Public pages.** `/predictions`, the dated pages and `/predictions/39-premier-league` show the full prediction table as soon as step 3 works (`SEO_SHOW_PICKS=0` shows only confidence). Submit `/sitemap.xml` in Google Search Console.
7. **Tune only with evidence.** Read the calibration tables, change one constant in `src/predictions/model.js` or `SAFE_MIN`, bump `MODEL_VERSION`, and keep the change only if the new version wins on the same matches.

## Listing predicted matches (`/api/predicted`)
The VIP tab and the Slip Generator list matches with `GET /api/predicted?days=3`, which reads the `predictions` table only (kick-off, league and teams are stored with every prediction). No request goes to the football data service. Locked viewers get the match and a teaser, never the pick. Each prediction a viewer may see carries `markets` (win/draw/loss, double chance, Over 1.5/2.5/3.5, both teams to score) summed from the stored score grid; the grid is never sent.

## Status
Built and tested, **switched off by default**: the match page shows "Predictions are coming
soon" and the VIP tab shows its sample notice. Turn it on for one device to try it:

- open the app once with `?flag=predictions:on` (use `:off` to undo), or
- `localStorage.setItem("scoutwave.flag.predictions", "on")`

Predictions are on by default (`FEATURE_DEFAULTS` in `src/features.js`); switch them off in Admin > Remote config.

## The model (`src/predictions/model.js`, version `poisson-v2`)
1. **Strengths.** From the league table it computes each team's attack and defence, first from
   *all* its games and then with a small home/away adjustment (a team's home record alone is
   too few games to trust). Everything is a ratio around 1 against the league average.
2. **Shrinkage is measured.** A team's record is pulled toward the league average by an
   amount estimated from how much teams really differ in this table (method of moments, between
   8 and 40 "average expected goals" of prior; 14 when the table is too small to tell). The
   home/away split is pulled toward the team's own overall record (40).
3. **Expected goals** = league average x attack x opponent defence (home/away aware), then a
   form nudge: last five results against the team's own season points per game, at most 5% on its
   own expected goals and 2.5% the other way on its opponent's.
4. **Scoreline grid.** A Poisson grid (0-8 goals each, small Dixon-Coles low-score correction),
   with the level scorelines scaled so an *average* match in this league has the league's real
   draw share (shrunk toward 26% with 30 games of prior). Gives win/draw/loss, over/under 2.5,
   both teams to score and the likeliest scores.
5. **Confidence** is "low" with under 5 games of data or a near coin-flip, "high" at 55%+ with
   at least 8 games.

The constants are sensible, not fitted (there is no history to fit them on yet). The server
records `poisson-v1` (frozen in `src/predictions/poisson-v1.js`, server-only) on the same matches
so the two are compared on identical data in Admin > Predictions. Keep a change only if it wins there.
`api/_models.js` lists what is recorded. To retire the old model, remove it from `SHADOWS`; to
try a new one, make `poisson-v3` the current model and move v2 into `SHADOWS`.

## Safer pick (0.40.0)
Picking the winner of every match cannot be right 80% of the time: bookmakers, with far more data than we have, call about 50 to 55% of match winners. What a model can do honestly is say *when* it is sure. For each match the model looks at four markets that are often very likely (home team wins or draws, away team wins or draws, over 1.5 goals, under 3.5 goals) and, if the likeliest of them is at 80% or more, shows it as the **safer pick**. Many matches have none.
- It uses the same score grid as everything else, so no probability changed. It is worked out in `safePickFromMatrix` (`src/predictions/metrics.js`) from the stored grid, so every past prediction can be graded on it.
- It is graded on its own (`safe` on each grade; `safeN` and `safeAccuracy` in the accuracy summary). The app shows the hit rate only after 30 graded safer picks. **The test of the model is whether that figure lands near 80% or above.** If it is lower (say 70%), the model's probabilities are too confident for that kind of match: raise `SAFE_MIN` (for example 0.85) or fix the calibration; do not hide the figure.
- Admin > Predictions already has calibration tables; use them to see where the model is over-confident before changing anything.

## ratings-v3 (shadow)
`src/predictions/ratings.js` fits attack, defence and home advantage from the season's finished matches with time decay and a ridge pull toward average. It is recorded beside v2 (never shown) at the cost of one extra `fixtures` call per competition; `PREDICT_RATINGS=0` turns it off. Promote it by making it the current model in `api/_models.js` only if it beats v2 on log loss over a few hundred shared matches.

Cost in API requests: one cached `standings` call per competition (10 min), plus the team
form the match header already loads. Nothing extra per prediction.

## Honest accuracy (`src/predictions/tracker.js`)
Every prediction made **before kick-off** is stored once per fixture and model version
(never after: no hindsight). When the match finishes, it is graded on the 90-minute result:
winner, over/under 2.5, both teams to score, and the Brier score for the 1X2 probabilities.
`accuracySummary()` feeds the "Tracked accuracy" card on the VIP tab. Storage is local to
the device today; the record shape is flat so it can move to a server table unchanged.

## Server-side tracking (0.20.0)

A scheduled job now records a prediction for **every** upcoming match, so accuracy covers all of them and the app shows exactly what was recorded. Setup is in the section "Switching on server-side tracking" below; everything is in `api/_predict.js`, `api/_report.js`, `api/cron.js` and the admin **Predictions** page.

**What runs** (`pg_cron`, see `supabase/cron.sql`):
- `04:30 UTC grade`: fetches finished matches and grades each recorded prediction on the 90-minute score (not extra time).
- `06:00 UTC predict`: fetches the not-started fixtures for today and the next 7 days (`PREDICT_DAYS`, default 8), one standings call per competition (largest and soonest first), and records a prediction for each at least 10 minutes before kick-off. Each competition is saved as soon as it is done, so a timeout or an empty quota loses nothing; matches not reached are picked up by the next daily run. **The first prediction for a match and model version is final** and never overwritten, so there is no hindsight.

**API cost.** The job never uses up the football API plan. The daily limit comes from the (free) status check, and the job leaves `PREDICT_KEEP_FREE_SHARE` of it untouched (default 30%) so the app and push alerts always have requests; one prediction run may spend at most `PREDICT_MAX_SHARE` of the limit (40%), grading `GRADE_MAX_SHARE` (15%), plus the `PREDICT_RESERVE` of 1. Example, 100 requests a day and 10 used: it may spend 40; with 81 used it spends nothing and waits for tomorrow. While it runs, every football answer reports how many requests are left today (visitors included) and the job stops at the floor, so the limit is never reached. `PREDICT_MAX_CALLS` (300) is a safety ceiling and `PREDICT_QUOTA_SHARE` (1) can hold more back. A low quota never breaks anything: matches already recorded are skipped and tomorrow's run carries on.

**Order: top leagues first.** Competitions are ranked by level (`src/predictions/tiers.js`): the big five and the European cups, then other first divisions, national tournaments and big cups, then second divisions, then unlisted competitions, and last lower divisions, youth, reserve and women's competitions (recognised by name). Inside a level the larger and sooner competition goes first. `PREDICT_PRIORITY` (league ids) puts chosen competitions ahead of everything. When the plan can only read one match at a time, a competition's matches are read together and predicted as a group, so every match in a league is judged against the same league averages. Requests are spent in order of importance:
1. The day lists of not-started matches, nearest day first (at most about 40% of the budget; days 3 to 7 are remembered for 12 hours, `PREDICT_LIST_CACHE_MINUTES`).
2. One league table per competition, which unlocks the current model for every match of that league: so one request can cover many matches. Competitions are ranked by how many matches they hold, counting the soonest kick-offs most.
3. Only when requests are spare after every competition has its table: the season's results (ratings-v3 comparison model) and, with `PREDICT_ODDS=1`, bookmaker odds.

Saved data costs nothing, so even with 0 requests left the run uses any table already saved in `api_cache`. The run stops starting new work after `PREDICT_TIME_BUDGET_MS` (45 s; keeps each run short) and says how many matches are waiting (`uncovered`). Recent form is free: it comes from the standings rows. A match is predicted the first time a run reaches it and that prediction is final, so a match 2 days out is predicted from the table as it stands then.

**What is stored** (`supabase/migrations/004_predictions.sql`): the prediction as the app shows it, the full 9x9 score matrix, the unrounded probabilities used for scoring, a snapshot of the inputs, and the grade. Stored inputs are what a future ratings model will be trained and back-tested on.

**What is measured** (admin > Predictions, and `GET /api/accuracy` once `PREDICT_MIN_PUBLISH` matches (default 200) are graded): winner accuracy, over/under 2.5 and both-teams-to-score accuracy, Brier score, log loss, exact score, real score in the top 3 and top 5, and calibration tables ("when we said 60%, how often did it happen?"). Guessing scores are 0.667 Brier and 1.099 log loss for 1X2.

**Benchmarks, same matches, same scoring.**
- *Bookmaker market* (`PREDICT_ODDS=1`): odds from one bookmaker, margin removed. This is the strongest yardstick there is: a model that can't beat or match the closing market has no edge. The edge and a quarter-Kelly figure are stored for the admin only; the app never shows stakes or betting advice.
- *Forebet*: not read automatically. Scoutwave does not scrape Forebet: it breaks their terms, breaks without warning, and would mean republishing their numbers. Instead, type in what their public page showed **before kick-off** for a sample of matches (admin > Predictions); lines entered after kick-off are kept but never counted.

**DeepSeek** (optional, `DEEPSEEK_API_KEY`, model `deepseek-v4-pro` unless `DEEPSEEK_MODEL` says otherwise; thinking mode is switched off because a two-sentence note needs no reasoning): writes a one-or-two-sentence plain-language note for the most confident matches. It is given only our numbers, may not invent injuries or news, and **never changes a probability**. A language model is a poor source of probabilities (it can't be calibrated or back-tested the way a statistical model can), so it is used for wording, and, since you asked for it, to estimate matches the statistical model cannot cover (`api/_jobs/aiPredict.js`, `DEEPSEEK_PREDICT` = `gaps` default, `all` or `off`). Those picks are marked AI and graded separately; check their record before trusting them.

**Honest scope: what is not built yet** (your lists, mapped to what the data allows):

| Item | Status |
|---|---|
| Attack/defence, home/away strength, league scoring baseline, Poisson, Dixon-Coles low-score correction, score matrix, 1X2, O/U 2.5, BTTS, correct score top 1/3/5, confidence class | **Built** (poisson-v1, improved in poisson-v2) |
| Recent form weighting | Built, small (last 5 against the team's own season, max 5%) |
| Odds comparison, value, fractional Kelly | **Built** (admin only) |
| Calibration *measurement* | **Built**; correcting for it waits for data. v2 already calibrates the league draw rate from the table |
| Benchmarks vs market and Forebet | **Built** (Forebet by hand) |
| Elo, time decay, strength of schedule, opponent-adjusted xG, H2H, injuries, goalkeeper, lineup impact, weather, HT/FT, correct-score ensembles, Monte Carlo, ML ensemble, walk-forward retraining | **Not yet.** They need match history the app doesn't hold today (API-Football's xG is not available for most competitions, and head-to-head and injuries cost one call per match). The tracking job stores today's inputs and results so these can be trained and back-tested; add each as its own small tested change with a new `MODEL_VERSION`, kept only if it beats the current model on log loss over the same matches (both are recorded side by side, see above). |

## Switching on server-side tracking
1. Run `supabase/migrations/004_predictions.sql` in the Supabase SQL editor.
2. Add `CRON_SECRET` (any long random string, 16+ characters) to the Vercel environment variables. Optional: `PREDICT_LEAGUES`, `PREDICT_ODDS=1`, `DEEPSEEK_API_KEY` +, see `docs/ENV_ADVANCED.md`.
3. Admin > Overview should show "Server-side prediction tracking" green. In admin > Predictions press *Record predictions now* to try it without waiting for 06:00 UTC.
4. Predictions stay hidden from users until the **Predictions** flag is turned on (Admin > Remote config). Turn it on once you have a few days of graded matches.
5. **Locking is enforced by the server** (when the *Account Premium and coins* flag is on). `GET /api/predictions` returns the full pick only to a signed-in person with active Premium or who unlocked that match with coins; everyone else gets a teaser for each match (how confident the model is and its rank among the matches asked for), never the pick, probabilities, score, expected goals, reasoning or note. Not signed in, an expired token, a suspended account and a sign-in outage all count as signed out (fails closed). Answers are `private, no-store`, so they are never shared between people. The app shows a lock with "Get Premium", "Unlock for N coins" or "Sign in to unlock", and never computes a pick on the device for someone who hasn't unlocked it. With the flag off the app is a demo and everything is open.
   Honest limit: the statistical model itself is code in the app (it also powers the offline demo), so a determined developer could re-implement the same maths from public data. What is protected is the stored, graded picks and the product's promise; keeping the model fully secret would mean moving it to the server only, at the cost of offline demo and slower first paint.

## Suggested next steps (in order of value)
1. ~~Server-side tracking~~ (done in 0.20.0). Publish the running accuracy only once it has a meaningful sample.
2. **Calibrate.** Compare predicted vs actual frequencies (e.g. all "60%" picks should win
   about 60%) and adjust the constants at the top of `model.js` (`KAPPA_VENUE`, `FORM_SLOPE`, `RHO`, ...).
3. **Better inputs.** Opponent-adjusted form, rest days, injuries and suspensions, and
   head to head. Add each as its own small, tested multiplier and keep `MODEL_VERSION`
   bumped so old and new predictions are graded separately.
4. **Ratings model.** Replace table goals with an Elo/Dixon-Coles rating fitted on several
   seasons of results (also covers cups and the start of a season).
5. **Premium wiring.** Decide what is free and what is locked (the VIP feed already locks
   per match through `isUnlocked`).

## Tests
Run `node` against the model in isolation: it has no DOM and no network, so it is easy to
test (probabilities sum to 100, stronger sides are favoured, thin data is shrunk, missing
data returns `null`, tracker never records after kick-off, extra time is ignored).

## Plans that cannot read league tables

Some football data plans (the free one, for example) refuse league tables for the current season ("Free plans do not have access to this season, try from 2022 to 2024") and any dates beyond tomorrow. The plan name comes with the free status check, so **a free plan is never sent a request it can only refuse**: the job goes straight to per-match mode and reads today and tomorrow only. If the plan name is not reported, the job adapts after one probe instead:
- It asks for one league table first. If the plan refuses ("plan: Free plans do not have access to this season..."), it stops asking, remembers that for 12 hours (then tries again, in case the plan changed) and switches to **per-match mode**.
- **Per-match mode** costs one football API request per match. The answer carries each team's season goals for and against and recent form, which is everything the current model needs. Matches are predicted soonest first, so with 19 requests left the 18 nearest matches are done (one request is kept in reserve). The older ratings comparison model needs a whole season of results and is not recorded in this mode.
- Day lists stop at the first date the plan refuses (`daysNote` says how many days could be read).
- A per-minute refusal ("rateLimit") is waited out and retried once (`PREDICT_RATE_WAIT_MS`, default 7000). Free plans allow about 10 requests a minute, so one run can only do a handful of matches: press **Record predictions now** again, or run the job more often, to work through the rest.
- Grading asks for results by match id (20 per request) when a date is refused.
- `PREDICT_SOURCE` forces a mode: `table`, `match`, or `auto` (default).
- Why a run recorded nothing is shown in the admin message and kept in the audit log (`apiErrors`, `skipped`): for example `the football data service refused 2 "predictions" requests: plan: ...`.

## Predicted matches in the admin

Admin > Predictions lists every match the server has predicted: kick-off, teams and league, our pick, home/draw/away percentages, likely score, over 2.5 goals and both-teams-to-score chances, confidence and, once played, the real score with a tick or cross. Filters: Upcoming, Waiting for result, Graded, All. Search by team or league.

## Predictions in the match list

Each match row in the app shows its prediction under the team names: the three chances (1 / X / 2) with the pick filled in, and the likely score. After full time it turns green with a tick if the pick was right, or is struck through with a cross if not (graded on the 90-minute score). For someone who has not unlocked it, the row shows a lock with how sure the model is, never the pick or any number.

**The app only reads what the server has stored.** Rows ask `GET /api/predictions?fixtures=...` (all rows in view go out as one request, and only rows near the screen ask). It never asks the football data service for a table or a prediction and never works out a pick on the phone: the old on-phone fallback was removed. A match with no stored prediction simply shows no strip, and the match page says no prediction has been recorded yet. Predictions are recorded by the scheduled job (or **Record predictions now** in the admin), before kick-off. The strip follows the *Predictions* flag.
