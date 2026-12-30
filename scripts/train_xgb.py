"""Usage: python scripts/train_xgb.py season1.csv season2.csv ...   (files written by backtest.mjs)
Needs: pip install xgboost pandas scikit-learn
Splits by date: oldest 60% trains, next 20% picks settings, newest 20% is scored once."""
import sys
import numpy as np
import pandas as pd
import xgboost as xgb
from sklearn.metrics import log_loss

df = pd.concat([pd.read_csv(f) for f in sys.argv[1:]]).drop_duplicates(["date", "home", "away"]).sort_values("date")
if len(df) < 1000:
    sys.exit(f"Only {len(df)} matches: add more seasons (at least 1000).")

y = df["result"].map({"home": 0, "draw": 1, "away": 2}).to_numpy()
X = df.drop(columns=["date", "home", "away", "result"])
a, b = df["date"].iloc[int(len(df) * 0.6)], df["date"].iloc[int(len(df) * 0.8)]
train, valid, test = df["date"] < a, (df["date"] >= a) & (df["date"] < b), df["date"] >= b

best = None
for depth in (2, 3, 4):
    for rate in (0.01, 0.03):
        model = xgb.XGBClassifier(objective="multi:softprob", eval_metric="mlogloss", max_depth=depth,
                                  learning_rate=rate, n_estimators=2000, early_stopping_rounds=50,
                                  min_child_weight=10, subsample=0.8, colsample_bytree=0.8, reg_lambda=5)
        model.fit(X[train], y[train], eval_set=[(X[valid], y[valid])], verbose=False)
        score = log_loss(y[valid], model.predict_proba(X[valid]), labels=[0, 1, 2])
        if best is None or score < best[0]:
            best = (score, model)

ours = X[test][["pHome", "pDraw", "pAway"]].to_numpy()
ours = ours / ours.sum(axis=1, keepdims=True)
xgb_loss = log_loss(y[test], best[1].predict_proba(X[test]), labels=[0, 1, 2])
base_loss = log_loss(y[test], ours, labels=[0, 1, 2])
best[1].save_model("xgb_1x2.json")
print(f"test matches: {int(test.sum())}")
print(f"log loss  xgboost {xgb_loss:.4f}  ratings-v3 {base_loss:.4f}  (lower is better)")
print("xgboost wins on this test" if xgb_loss < base_loss else "keep ratings-v3")
