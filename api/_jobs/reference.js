// Background figures DeepSeek reads before it predicts. Source: TuringStats' own report on 1,149 matches,
// April to October 2026 (https://turingstats.com/blog/ai-correct-score-prediction-today), not checked by us.
// Mixed leagues: this season's statistics for the two teams always count for more.
export const REFERENCE = {
  sample: "1,149 matches, mixed leagues, April to October 2026",
  averageTotalGoals: 3.0,
  matchesWith3OrMoreGoalsPct: 58,
  bothTeamsScoredPct: 56,
  commonFinalScoresPct: { "1-1": 10.2, "2-1": 9.0, "1-0": 8.0, "0-1": 7.1, "1-2": 6.9, "2-0": 6.2, "0-0": 5.4, "2-2": 5.4 },
};
