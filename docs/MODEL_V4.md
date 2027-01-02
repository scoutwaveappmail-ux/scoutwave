# ratings-v4 and blend-v1 (1X2 and correct score)

## Backtest
36,900 matches from 18 European leagues, July 2020 to 2026, every model on the same matches, each seeing only earlier
results. Settings were chosen on 2015-2020 only. Data: github.com/xgabora/Club-Football-Match-Data-2000-2025.

| model | 1X2 hit | log loss | RPS | exact | top 3 |
|---|---|---|---|---|---|
| poisson-v2 (live) | 47.8% | 1.031 | 0.2128 | 12.5% | 32.8% |
| ratings-v3 (shadow) | 48.0% | 1.031 | 0.2127 | 12.4% | 32.6% |
| ratings-v4 | 49.2% | 1.017 | 0.2088 | 13.2% | 33.4% |
| blend-v1 (v4 + market) | 50.6% | 1.001 | 0.2035 | 13.5% | 34.8% |

Score shown to users: 8.7% exact today, 11.1% if it only has to agree with the pick, 12.5% for the plain likeliest score.

Limits: market alone is as good as the blend for 1X2 (log loss 0.9995), so the blend's gain is the market's information.
The dataset's odds may be taken closer to kick-off than the odds the job reads; expect less live. Outside tip sites and
DeepSeek have no history here and are unmeasured. With only the current season, the v4 ratings are no better than v2.
Form, rest days, H2H, blank/clean sheets and Elo added about 0.001 log loss on top of the ratings: not shipped.

## Rerun
    node scripts/evaluate.mjs --from 2020-07-01 matches.csv
    node scripts/evaluate.mjs season2024.json season2025.json season2026.json   # one competition

## Switching on
1. Run `supabase/migrations/017_full_time_tips.sql`; re-run the new `scoutwave-blend` line in `supabase/cron.sql`.
2. Deploy. ratings-v4 is recorded as a shadow (needs a plan that reads league tables and past seasons; 2 extra
   requests per competition per 30 days). `PREDICT_ODDS=1` gives the blend its market figures.
3. Outside tips: admin API action `tips_import` with `{ "text": "source,date,home,away,p1,pX,p2,over25,2-1|1-0" }`.
4. After 300+ graded matches compare in Admin > Predictions (modelCompare): log loss, winner, exact, top 3.
5. Promote a winner: `PREDICT_SERVE_MODEL=blend-v1` (or `ratings-v4`) and `PREDICT_SERVE_SINCE=<ISO time>`. A match
   without that model's row falls back as before. A blend made later can change a pick someone already saw.
6. Shown score: `PREDICT_PICK_SCORE_SINCE=<ISO time>` (graded as `shownExact`).

Settings: `BLEND_MARKET_WEIGHT` (0.85), `BLEND_WINDOW_HOURS` (12), `BLEND_SCORE_WEIGHT` (0, untested).
