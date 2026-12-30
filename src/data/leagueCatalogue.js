// The main competitions, with API-Football's ids. Shown only when no live or saved list can be had,
// so the Leagues screen never opens on an error. Crests and flags come from the image CDN.
const MEDIA = "https://media.api-sports.io/";
const rows = (country, flag, list) => list.map(([id, name, type = "League"]) => ({
  league: { id, name, type, logo: MEDIA + "football/leagues/" + id + ".png" },
  country: { name: country, flag: flag ? MEDIA + "flags/" + flag + ".svg" : "" },
}));

export const LEAGUE_CATALOGUE = [
  ...rows("World", "", [[1, "World Cup", "Cup"], [2, "UEFA Champions League", "Cup"], [3, "UEFA Europa League", "Cup"], [848, "UEFA Europa Conference League", "Cup"], [4, "Euro Championship", "Cup"], [6, "Africa Cup of Nations", "Cup"], [9, "Copa America", "Cup"], [12, "CAF Champions League", "Cup"], [15, "FIFA Club World Cup", "Cup"]]),
  ...rows("England", "gb-eng", [[39, "Premier League"], [40, "Championship"], [45, "FA Cup", "Cup"], [48, "League Cup", "Cup"]]),
  ...rows("Spain", "es", [[140, "La Liga"], [143, "Copa del Rey", "Cup"]]),
  ...rows("Italy", "it", [[135, "Serie A"], [137, "Coppa Italia", "Cup"]]),
  ...rows("Germany", "de", [[78, "Bundesliga"], [79, "2. Bundesliga"], [81, "DFB Pokal", "Cup"]]),
  ...rows("France", "fr", [[61, "Ligue 1"], [66, "Coupe de France", "Cup"]]),
  ...rows("Netherlands", "nl", [[88, "Eredivisie"]]),
  ...rows("Portugal", "pt", [[94, "Primeira Liga"]]),
  ...rows("Belgium", "be", [[144, "Jupiler Pro League"]]),
  ...rows("Turkey", "tr", [[203, "Süper Lig"]]),
  ...rows("Scotland", "gb-sct", [[179, "Premiership"]]),
  ...rows("Nigeria", "ng", [[399, "NPFL"]]),
  ...rows("Egypt", "eg", [[233, "Premier League"]]),
  ...rows("South Africa", "za", [[288, "Premier Soccer League"]]),
  ...rows("Morocco", "ma", [[200, "Botola Pro"]]),
  ...rows("USA", "us", [[253, "Major League Soccer"]]),
  ...rows("Mexico", "mx", [[262, "Liga MX"]]),
  ...rows("Brazil", "br", [[71, "Serie A"]]),
  ...rows("Argentina", "ar", [[128, "Liga Profesional Argentina"]]),
  ...rows("Saudi Arabia", "sa", [[307, "Pro League"]]),
];
