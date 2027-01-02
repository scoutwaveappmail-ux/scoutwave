// Run with:  node tests/logos.test.mjs   (the VIP feed finds a logo for matches from backup sources)
import assert from "node:assert/strict";
const { asMatch, borrowLogos } = await import("../server/predicted.js");
const kickoff = "2027-01-03T15:00:00Z";
const backup = { fixture_id: 5000000001, kickoff, league_id: 5000000002, league_name: "Premier League", home_id: 5000000003, home_name: "Arsenal", away_id: 5000000004, away_name: "Chelsea", prediction: {} };
const real = { ...backup, fixture_id: 10, league_id: 39, home_id: 42, away_id: 49 };
assert.equal(asMatch(backup, {}).home.logo, "");
assert.equal(asMatch({ ...backup, prediction: { logos: { home: "https://x.test/a.png" } } }, {}).home.logo, "https://x.test/a.png");
assert.equal(asMatch(borrowLogos([backup], [backup, real])[0], {}).home.logo, "https://media.api-sports.io/football/teams/42.png");
assert.equal(borrowLogos([backup], [{ ...real, home_name: "Everton" }])[0], backup);
console.log("ok  backup matches get logos");
