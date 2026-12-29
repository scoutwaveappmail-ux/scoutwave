// The other sources' prices, put into API-Football's odds shape so the app reads them all the same way.
// rows: [{ book, h, d, a }] (home, draw, away)
export function toOddsBody(rows) {
  const price = (v) => (Number(v) > 1 ? String(v) : null);
  const bookmakers = [];
  for (const row of rows) {
    const values = [["Home", row.h], ["Draw", row.d], ["Away", row.a]].map(([value, odd]) => ({ value, odd: price(odd) })).filter((v) => v.odd);
    if (row.book && values.length) bookmakers.push({ name: String(row.book), bets: [{ id: 1, name: "Match Winner", values }] });
  }
  return bookmakers.length ? [{ bookmakers }] : [];
}
