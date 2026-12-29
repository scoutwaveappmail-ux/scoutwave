// Turns a GOAL API fixture row into the shape the app already understands (API-Football's), so nothing in the app has to
// know a second provider exists.
//
// What is documented for a GOAL fixture row: homeTeam.name, awayTeam.name, homeScore, awayScore, a match status
// (SCHEDULED, LIVE, FINISHED, HALF_TIME, AFTER_ET, AFTER_PEN, POSTPONED, CANCELLED, AWARDED, ABANDONED, SUSPENDED), the
// clock (matchMinute, matchElapsed, matchExtra, matchPeriod) and half-time scores. What is NOT published is the field
// names for kick-off time, league and team ids and crests ("rows are provider-shaped and change"), so those are looked
// up under several likely names. Run scripts/goal-probe.mjs with your key to see the real names and, if one differs, add
// it to the list below: nothing else needs to change.
//
// GOAL ids are strings in GOAL's own id space. They are turned into numbers far above anything API-Football uses, so a
// GOAL match can never be mistaken for an API-Football match (and the stored predictions, keyed by API-Football ids,
// never attach to the wrong match). Such matches show scores and times; they have no prediction.
export const GOAL_ID_BASE = 2_000_000_000;

export function goalNumericId(id) {
  const s = String(id ?? "");
  if (!s) return null;
  if (/^\d{1,9}$/.test(s)) return GOAL_ID_BASE + Number(s);
  let h = 2166136261; // FNV-1a, so the same string is always the same number
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return GOAL_ID_BASE + 1_000_000_000 + (h % 900_000_000);
}
export const isGoalId = (n) => Number(n) >= GOAL_ID_BASE;

const pick = (obj, names) => { for (const n of names) { const v = obj?.[n]; if (v !== undefined && v !== null && v !== "") return v; } return undefined; };
const num = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

// ISO kick-off from whichever field the row has. A date-only value plus a time-of-day is combined; a value with no zone
// is read as UTC. null when nothing parseable is there (the row is then left out: a match with no time can't be placed).
export function kickoffOf(row) {
  let v = pick(row, ["kickoffTime", "kickoffAt", "kickoff", "startTime", "startsAt", "scheduledAt", "matchDateTime", "matchStart", "utcDate", "datetime", "dateTime", "matchDate", "date"]);
  if (v === undefined) return null;
  if (typeof v === "number") { const ms = v > 1e11 ? v : v * 1000; return Number.isFinite(ms) ? new Date(ms).toISOString() : null; }
  v = String(v).trim();
  const time = pick(row, ["matchTime", "kickoffClock", "time"]);
  if (/^\d{4}-\d{2}-\d{2}$/.test(v) && time && /^\d{1,2}:\d{2}/.test(String(time))) v = `${v}T${String(time).trim().padStart(5, "0").slice(0, 5)}:00Z`;
  else if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?(\.\d+)?$/.test(v)) v = v.replace(" ", "T") + "Z"; // no zone given: UTC
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

const STATUS = {
  SCHEDULED: ["NS", "Not Started"], LIVE: ["LIVE", "In Progress"], FINISHED: ["FT", "Match Finished"], HALF_TIME: ["HT", "Halftime"],
  AFTER_ET: ["AET", "Match Finished After Extra Time"], AFTER_PEN: ["PEN", "Match Finished After Penalty"], POSTPONED: ["PST", "Match Postponed"],
  CANCELLED: ["CANC", "Match Cancelled"], AWARDED: ["AWD", "Technical Loss"], ABANDONED: ["ABD", "Match Abandoned"], SUSPENDED: ["SUSP", "Match Suspended"],
};
const PERIOD = { FIRST_HALF: ["1H", "First Half"], SECOND_HALF: ["2H", "Second Half"], HALF_TIME: ["HT", "Halftime"], EXTRA_TIME: ["ET", "Extra Time"], PENALTIES: ["P", "Penalty In Progress"] };

export function statusOf(row) {
  const raw = String(pick(row, ["matchStatus", "status", "state"]) ?? "").toUpperCase().replace(/[\s-]+/g, "_");
  const same = { FT: "FINISHED", FULL_TIME: "FINISHED", FULLTIME: "FINISHED", ENDED: "FINISHED", COMPLETED: "FINISHED", AET: "AFTER_ET", PEN: "AFTER_PEN", HT: "HALF_TIME" };
  const base = STATUS[raw] || STATUS[same[raw]] || (raw === "NOT_STARTED" ? STATUS.SCHEDULED : raw === "IN_PLAY" || raw === "INPLAY" ? STATUS.LIVE : null);
  const period = PERIOD[String(row?.matchPeriod || "").toUpperCase()];
  let [short, long] = base || ["NS", "Not Started"];
  if (short === "LIVE" && period) [short, long] = period; // a live match says which half it is in
  let elapsed = num(row?.matchElapsed);
  if (elapsed === null) { const m = String(row?.matchMinute ?? "").match(/^(\d{1,3})/); elapsed = m ? Number(m[1]) : null; }
  if (!["1H", "2H", "ET", "LIVE", "HT", "P", "FT", "AET", "PEN"].includes(short)) elapsed = null;
  return { long, short, elapsed, extra: num(row?.matchExtra) };
}

function teamOf(row, side) {
  const t = row?.[side + "Team"];
  const obj = t && typeof t === "object" ? t : {};
  const name = pick(obj, ["name", "shortName", "title"]) ?? pick(row, [side + "TeamName", side + "Name"]) ?? (typeof t === "string" ? t : undefined);
  const id = pick(obj, ["id", "_id", "teamId"]) ?? pick(row, [side + "TeamId"]);
  const logo = pick(obj, ["logo", "logoUrl", "badge", "crest", "image", "imageUrl"]) ?? pick(row, [side + "TeamLogo"]);
  return { id: id === undefined ? null : goalNumericId(id), name: name === undefined ? "" : String(name), logo: logo === undefined ? "" : String(logo) };
}

function leagueOf(row) {
  const l = row?.league && typeof row.league === "object" ? row.league : {};
  const id = pick(l, ["id", "_id", "leagueId"]) ?? pick(row, ["leagueId", "competitionId"]);
  return {
    id: id === undefined ? null : goalNumericId(id),
    name: String(pick(l, ["name", "title"]) ?? pick(row, ["leagueName", "competitionName", "competition", "tournament"]) ?? ""),
    country: String(pick(l, ["country", "countryName"]) ?? pick(row, ["countryName", "country"]) ?? ""),
    logo: String(pick(l, ["logo", "logoUrl", "image"]) ?? pick(row, ["leagueLogo"]) ?? ""),
    flag: null, season: num(pick(row, ["season"]) ?? l.season) ?? new Date().getUTCFullYear(), round: String(pick(row, ["round", "stage", "matchday"]) ?? ""),
  };
}

// -> an API-Football fixture, or null if the row can't be shown (no id, no usable kick-off time, or no team names).
export function mapFixture(row) {
  if (!row || typeof row !== "object") return null;
  const id = goalNumericId(pick(row, ["id", "_id", "fixtureId", "matchId"]));
  const date = kickoffOf(row), home = teamOf(row, "home"), away = teamOf(row, "away");
  if (id === null || !date || !home.name || !away.name) return null;
  const status = statusOf(row);
  const gh = num(pick(row, ["homeScore", "homeTeamScore"]) ?? row.score?.home), ga = num(pick(row, ["awayScore", "awayTeamScore"]) ?? row.score?.away);
  const started = !["NS", "PST", "CANC"].includes(status.short);
  const done = ["FT", "AET", "PEN"].includes(status.short);
  const decided = started && gh !== null && ga !== null && gh !== ga;
  return {
    fixture: { id, goalId: String(pick(row, ["id", "_id", "fixtureId", "matchId"])), referee: null, timezone: "UTC", date, timestamp: Math.floor(Date.parse(date) / 1000), periods: { first: null, second: null }, venue: { id: null, name: null, city: null }, status },
    league: leagueOf(row),
    teams: { home: { ...home, winner: decided ? gh > ga : null }, away: { ...away, winner: decided ? ga > gh : null } },
    goals: { home: started ? gh : null, away: started ? ga : null },
    score: { halftime: { home: num(row.homeTeamHalftimeScore), away: num(row.awayTeamHalftimeScore) }, fulltime: { home: done ? gh : null, away: done ? ga : null }, extratime: { home: null, away: null }, penalty: { home: null, away: null } },
    source: "goal",
  };
}

export const mapFixtures = (rows) => (Array.isArray(rows) ? rows : []).map(mapFixture).filter(Boolean).sort((a, b) => a.fixture.timestamp - b.fixture.timestamp);

// ---- Match details. Each row says which side ("home" / "away") it belongs to; the app fills in the team it already has.
const playerId = (v) => (v === undefined || v === null || v === "" ? null : goalNumericId(v));
const POS = { goalkeepers: "G", defenders: "D", midfielders: "M", forwards: "F" };

function mapPlayer(row) {
  const name = pick(row, ["lineupPlayer", "playerName", "name"]);
  if (name === undefined) return null;
  return { player: {
    id: playerId(row.playerId), name: String(name), number: num(row.lineupNumber), grid: null,
    pos: POS[String(row.playerPosition || "").toLowerCase()] || "", photo: String(row.playerImage || ""),
  } };
}
// lineupPosition is text ("1" is the keeper), so it is sorted as a number.
const players = (rows) => (Array.isArray(rows) ? [...rows] : []).sort((a, b) => (num(a?.lineupPosition) ?? 99) - (num(b?.lineupPosition) ?? 99)).map(mapPlayer).filter(Boolean);

export function mapLineups(data) {
  return ["home", "away"].map((side) => {
    const team = data?.[side], startXI = players(team?.startingLineups);
    if (!startXI.length) return null;
    const c = [team.coach].flat()[0];
    const coach = typeof c === "string" ? c : pick(c, ["lineupPlayer", "name", "coachName"]);
    return { side, formation: String(data?.[side + "Formation"] || "") || null, startXI, substitutes: players(team.substitutes), coach: { name: coach ? String(coach) : null } };
  }).filter(Boolean);
}

const minuteOf = (v) => { const m = String(v ?? "").match(/^\s*(\d{1,3})(?:\s*\+\s*(\d{1,2}))?/); return m ? { elapsed: Number(m[1]), extra: m[2] ? Number(m[2]) : null } : { elapsed: null, extra: null }; };

// Goals and cards are two separate GOAL endpoints; merged here by minute. Substitutions are not mapped yet.
export function mapEvents(goals, cards) {
  const list = [];
  const add = (row, type, detail, homeName, awayName, homeId, awayId, assist) => {
    const side = row?.[homeName] ? "home" : row?.[awayName] ? "away" : null;
    if (!side) return;
    list.push({ side, type, detail, time: minuteOf(row.time),
      player: { id: playerId(row[side === "home" ? homeId : awayId]), name: String(row[side === "home" ? homeName : awayName]) },
      assist: { id: null, name: assist ? String(row[side + "Assist"] || "") || null : null } });
  };
  for (const g of Array.isArray(goals) ? goals : []) {
    const own = /\(o\.?g\.?\)/i.test(String(g?.homeScorer || g?.awayScorer || ""));
    add(g, "Goal", own ? "Own Goal" : "Normal Goal", "homeScorer", "awayScorer", "homeScorerId", "awayScorerId", true);
  }
  for (const c of Array.isArray(cards) ? cards : []) add(c, "Card", /red/i.test(String(c?.card)) ? "Red Card" : "Yellow Card", "homeFault", "awayFault", "homePlayerId", "awayPlayerId", false);
  return list.sort((a, b) => (a.time.elapsed ?? 999) - (b.time.elapsed ?? 999) || (a.time.extra ?? 0) - (b.time.extra ?? 0));
}
