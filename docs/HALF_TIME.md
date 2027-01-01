# Half time and HT/FT

## Diagnosis of the old calculation
- Nothing measured it. The grade job read full-time scores and dropped the half-time score, so HT and HT/FT accuracy was unknown.
- One first-half share (0.45) for every competition, never fitted. This is a smaller problem than it looks: moving the share from
  0.42 to 0.47 moves the half-time draw chance by about 3 points, and real league differences are probably smaller than that range.
- Halves were assumed independent, with no check on the half-time draw rate.
- The pick shown is limited to what the predicted full-time score allows (markets.js), so it is not always the likeliest option.
  Every HT/FT pick ends in the predicted result. The admin report measures the shown pick separately.

## The calculation now (src/predictions/halves.js)
Each final score in the grid is split into halves (binomial, `share`), with level splits multiplied by `level`. Full-time chances
are preserved exactly. With the defaults it matches the old numbers to within 1 point.

- `share`: per competition, pulled toward the seed or overall figure. Own data counts half at 2000 goals.
- `level`: one figure for all competitions, pulled toward 1.
- Both learn from graded matches (recent ones weigh more; half-life two years), are refreshed daily and are saved in
  `prediction.half` before kick-off, so grading uses what was shown. The field is not sent to the app.
- The four constants (2000 goals, 0.08 spread of `level`, two-year half-life, limits) are judgement calls, not fitted.

Not done on purpose: per-team first-half tendencies (a season gives too few goals per team to separate them from luck).

## Data
- From now on: `score.halftime`, already in the fixtures answers the grade job reads (no extra requests). Stored in `grade.half`.
- Earlier graded matches have no half-time score and are not backfilled.
- Optional head start: football-data.co.uk CSVs carry HTHG/HTAG. `node tools/half-seed.mjs *.csv > src/predictions/halfSeed.js`,
  then `node scripts/build-shell.mjs`. Check their terms of use first. League names in the seed must match API-Football's.

## Measuring
- Historical: `node tools/backtest.mjs season1.csv season2.csv` prints half-time figures for "fixed45" and "fitted". Each match
  uses only earlier matches from the same file.
- Live: Admin > Predictions > Accuracy > Half time. "Recorded" against "Fixed 45%" on the same matches.
- Judge by RPS and log loss, not hit rate. Expect to need thousands of matches to see a difference this small.

## Outside tips
| Site | Publishes HT / HT-FT | Terms (looked at 1 Jan 2027) |
|---|---|---|
| Forebet | Both | No copying without permission, no commercial use without written permission |
| PredictZ | Not checked | Asks you to contact them before reproducing material |
| WinDrawWin | Third-party pages say HT/FT and half-time stats | Not checked |
| SoccerVista, Betegy, KickOff, FootballPredictions.net | Not checked | Not checked |

No scraper is included. Scoutwave is a paid product, so ask each site for permission or a feed first. This also applies to the
existing hand-typed Forebet 1X2 import.

- Input: admin API action `half_tips_import`, body `{ text }`, one line per tip (format in src/predictions/external.js). No screen yet.
- Storage: `prediction_benchmarks`, source `ht:<site>`, `probs = { ht?: {1,X,2}, htPick?, htftPick? }`, `made_at`, `late`
  (entered after kick-off: ignored). Run `supabase/migrations/016_half_tips.sql` first. The first entry per match and site is kept.
- Matching: by fixture date or kick-off (3 h) and both team names (sameMatch.js). Used only when exactly one match fits.
- Combining: `consensus()` gives vote, agreement share and average HT percentages. `blend()` exists but nothing calls it.
- Jobs: predict ignores the tips; the admin report compares them at read time.
- If a site grants a feed: fetch once per page per day in its own cron task, cache in api_cache, back off on 429/403, follow
  their stated limits, and write rows in the same shape. It uses none of the football API budget.
- Before blending: a source needs at least a few hundred matches, and the blend weight must be picked on older matches and
  beat the model on newer ones.

## Settings and risks
- `HALF_FIT=0` switches the learning off. No other new settings. Half-time grading needs no database change.
- The daily settings query uses a JSON path filter (`grade->half`) that has not been run against a live database. Check the
  function log for "half-time settings not read" after deploying; predictions are still recorded if it fails.
- Providers that give no half-time score (Highlightly) leave a match without half-time grading.
