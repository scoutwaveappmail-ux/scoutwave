# Prediction checklist (from your notebook page)

## Added to XGBoost training (src/predictions/features.js)
- Head-to-head: up to 5 earlier meetings in the data
- Home-only and away-only form
- Failed to score ("blank game") and clean sheet rates
- Already there: last five matches, rest days

## Added to the backtest (scripts/backtest.mjs)
- Exact score hit rate and top-three score hit rate

## Not added to training
Next five matches, coach, referee, league, player form, missing players,
formation, tactics, social media, Forebet and AiScore information.

## To test on real data
1. node scripts/backtest.mjs fixtures.json  (once per season)
2. Rename each features.csv
3. python scripts/train_xgb.py season1.csv season2.csv ...  (1,000+ matches)

Tested so far with made-up matches only, so any accuracy gain is unproven.
The live app's picks and correct scores are unchanged.
