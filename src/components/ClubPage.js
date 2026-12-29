import { h, text } from "../utils/h.js";
import { createTabbedPage, emptyNode } from "../utils/tabbedPage.js";
import {
  getTeamById, getTeamSquad, getTeamFixtures, getTeamStatistics, getTeamLeagues, getStandings, getCoach,
  getTeamSeasons, getTeamLeaguesForSeason, getTeamSeasonFixtures, getTeamPlayers,
} from "../api/footballApi.js";
import { buildSlug } from "../utils/slug.js";
import { getBestSeason, seasonLabel, resultFor } from "../utils/fixtures.js";
import { metaLine, entityRow, entityList, seasonPicker, seasonSlot, pills, favoriteStarButton, headerActions } from "../utils/ui.js";
import { openShareSheet } from "./ShareSheet.js";
import { showToast } from "../toast.js";
import { asyncSection, sectionShell, statTiles, kvCard, formChips } from "../utils/sections.js";
import { FixtureCard, groupByDay } from "./FixtureCard.js";
import { skeletonFor } from "./SkeletonPresets.js";
import { errorNode } from "../utils/tabbedPage.js";
import { navigate } from "../router.js";
import { showPhotos } from "../perf.js";
import { heroForm, lastFiveCard, topPerformersCard, standingsCard, historyCard } from "./ClubInsights.js";
import { pickTable } from "../clubStats.js";
import { safeMessage } from "../utils/errors.js";

// Team statistics need a league + season. `current=true` can list cups first,
// so prefer the domestic league entry. `rows` keeps every current competition.
function resolveContext(id) {
  return getTeamLeagues(id)
    .then((rows) => {
      const entry = rows.find((r) => r.league?.type === "League") || rows[0];
      return { leagueId: entry?.league?.id || null, season: getBestSeason(entry), entry, rows };
    })
    .catch(() => ({ leagueId: null, season: null, entry: null, rows: [] }));
}

// The competitions a club played in a chosen (older) season.
function resolveSeasonContext(id, season) {
  return getTeamLeaguesForSeason(id, season).then((rows) => {
    const entry = rows.find((r) => r.league?.type === "League") || rows[0];
    return { leagueId: entry?.league?.id || null, season, entry, rows };
  });
}

export function ClubPage({ id, onBack, isFavorite, onToggleFavorite }) {
  const teamPromise = getTeamById(id).then((rows) => rows[0] || null);
  const baseCtx = resolveContext(id); // the club's current season + league
  // ctx.season === null means "the current season" (the default view). Picking
  // another season sets it and reloads every tab.
  const ctx = { season: null, competition: null };
  const seasonBar = seasonSlot();

  const page = createTabbedPage({
    title: "Club",
    onBack,
    action: headerActions(
      favoriteStarButton({ isFavorite, onToggle: onToggleFavorite }),
      h("button", { type: "button", className: "icon-button share-header-button", "aria-label": "Share club", onClick: () => {
        teamPromise.then((entry) => {
          if (!entry) { showToast("This club isn't available to share yet.", "error"); return; }
          openShareSheet("club", entry);
        });
      } }, [h("i", { "data-lucide": "share-2" })])
    ),
    hero: seasonBar.node,
    tabs: [
      { id: "overview", label: "Overview", skeleton: "overview", load: () => loadOverview(id, teamPromise, baseCtx, ctx, () => page.setTab("squad")) },
      { id: "matches", label: "Matches", skeleton: "cards", load: () => loadMatches(id, ctx) },
      { id: "squad", label: "Squad", skeleton: "people", load: () => loadSquad(id, ctx) },
      { id: "stats", label: "Stats", skeleton: "stats", load: () => loadStats(id, baseCtx, ctx) },
    ],
  });

  Promise.all([getTeamSeasons(id), baseCtx])
    .then(([rows, base]) => {
      const years = [...new Set((Array.isArray(rows) ? rows : []).map(Number).filter(Number.isInteger))].sort((a, b) => b - a);
      if (years.length < 2) return seasonBar.hide();
      const current = years.includes(base.season) ? base.season : years[0];
      seasonBar.show(seasonPicker({
        options: years.map((year) => ({ value: year, label: seasonLabel(base.entry, year) })),
        value: current,
        onChange: (value) => {
          const year = Number(value);
          ctx.season = year === base.season ? null : year;
          ctx.competition = null;
          page.reload();
        },
      }));
    })
    .catch(() => seasonBar.hide());
  return page;
}

const byTime = (a, b) => (a.fixture?.timestamp || 0) - (b.fixture?.timestamp || 0);
const dash = "\u2013";
const orDash = (v) => (v == null || v === "" ? dash : v);

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------
function pickCoach(rows, teamId) {
  const list = Array.isArray(rows) ? rows : [];
  // Only a manager whose spell at this club is still open; never guess.
  // Old spells are sometimes left open, so of the open ones take the most recently started.
  const since = (c) => Math.max(-1, ...(c.career || []).filter((step) => step.team?.id === teamId && !step.end).map((step) => Date.parse(step.start) || 0));
  return list.filter((c) => since(c) >= 0).sort((a, b) => since(b) - since(a))[0] || null;
}

function stadiumCard(venue) {
  if (!venue?.name) return null;
  const tiles = statTiles([["Capacity", venue.capacity ? Number(venue.capacity).toLocaleString() : null], ["Surface", venue.surface ? String(venue.surface).replace(/^./, (c) => c.toUpperCase()) : null]]);
  const props = { className: "card stadium-card" };
  const content = [
    venue.image && showPhotos() ? h("img", { className: "stadium-image", src: venue.image, alt: "", loading: "lazy" }) : null,
    h("div", { className: "stadium-body" }, [
      text("strong", { className: "info-card-title" }, venue.name),
      metaLine([venue.city, venue.address], "meta-line"),
      tiles,
    ]),
  ];
  if (venue.id) return h("button", { ...props, type: "button", onClick: () => navigate("/venue/" + buildSlug(venue.id, venue.name)), "aria-label": "Open " + venue.name }, content);
  return h("div", props, content);
}

function loadOverview(id, teamPromise, contextPromise, ctx, openSquad = null) {
  return teamPromise.then((entry) => {
    if (!entry) return emptyNode("Club not found.");
    const { team, venue } = entry;

    // Five result chips straight under the crest. Uses the same request as the "Last 5 matches" card below.
    const heroFormSlot = h("div", { className: "hero-form-slot" });
    const formRows = ctx.season != null ? getTeamSeasonFixtures(id, ctx.season) : getTeamFixtures(id, { last: 5 });
    formRows.then((rows) => { const chips = heroForm(rows, id); if (chips) heroFormSlot.replaceChildren(chips); }).catch(() => {});

    const root = h("div", { className: "entity-page-inner" }, [
      h("section", { className: "entity-hero" }, [
        h("img", { className: "entity-logo", src: team.logo, alt: team.name }),
        heroFormSlot,
        text("h1", { className: "entity-title" }, team.name),
        metaLine([team.country, team.founded ? "Founded " + team.founded : null], "meta-line entity-meta"),
      ]),
    ]);

    const viewingPast = ctx.season != null;
    const tableFor = (c, season) => (c.leagueId ? getStandings(c.leagueId, season).then((resp) => ({ table: pickTable(resp, c.leagueId), ctx: c })) : null);
    const standingsSection = (loadCtx, season) => asyncSection({
      title: "",
      skeleton: "tiles",
      load: () => loadCtx().then((c) => tableFor(c, season ?? c.season)),
      render: (data) => {
        const league = data?.ctx.entry?.league;
        return data?.table ? standingsCard(data.table, id, { league, onOpenLeague: league ? () => navigate("/league/" + buildSlug(league.id, league.name)) : null }) : null;
      },
    });
    const performersSection = (seasonPromise) => asyncSection({
      title: "Top performers",
      skeleton: "tiles",
      load: () => seasonPromise().then((season) => (season ? getTeamPlayers(id, season) : [])),
      render: (rows) => topPerformersCard(rows, id, { onSeeAll: openSquad }),
    });

    // Time-based sections only make sense for the current season; a past season gets the same cards for
    // that season. Manager and history are "now" things, left out of past seasons rather than risk showing the wrong person.
    if (viewingPast) root.append(
      asyncSection({ title: "", skeleton: "card", load: () => getTeamSeasonFixtures(id, ctx.season), render: (rows) => lastFiveCard(rows, id) }),
      performersSection(() => Promise.resolve(ctx.season)),
      standingsSection(() => resolveSeasonContext(id, ctx.season), ctx.season)
    );
    else root.append(
      asyncSection({
        title: "Next match",
        skeleton: "card",
        load: () => getTeamFixtures(id, { next: 1 }),
        render: (rows) => (rows[0] ? FixtureCard(rows[0], { teamId: id, showLeague: true }) : null),
      }),
      asyncSection({ title: "", skeleton: "card", load: () => getTeamFixtures(id, { last: 5 }), render: (rows) => lastFiveCard(rows, id) }),
      performersSection(() => contextPromise.then((c) => c.season)),
      standingsSection(() => contextPromise),
      asyncSection({
        title: "",
        skeleton: "tiles",
        load: () => Promise.all([getTeamSeasons(id), contextPromise]),
        render: ([rows, c]) => (c.leagueId ? historyCard({ teamId: id, seasons: (Array.isArray(rows) ? rows : []).map(Number), leagueId: c.leagueId, currentSeason: c.season, entry: c.entry }) : null),
      }),
      asyncSection({
        title: "Manager",
        skeleton: "person",
        load: () => getCoach(id),
        render: (rows) => {
          const coach = pickCoach(rows, id);
          if (!coach?.name) return null;
          return entityList([entityRow({
            image: coach.photo, round: true, title: coach.name,
            subtitle: [coach.nationality, coach.age ? coach.age + " years" : null].filter(Boolean).join(", "),
          })]);
        },
      })
    );

    const stadium = stadiumCard(venue);
    if (stadium) {
      const { root: section, body } = sectionShell("Stadium");
      body.appendChild(stadium);
      root.appendChild(section);
    }

    const facts = kvCard([
      ["Country", team.country], ["Founded", team.founded], ["Club code", team.code], ["Type", team.national ? "National team" : "Club"],
    ]);
    if (facts) {
      const { root: section, body } = sectionShell("Club facts");
      body.appendChild(facts);
      root.appendChild(section);
    }
    return root;
  });
}

// ---------------------------------------------------------------------------
// Matches
// ---------------------------------------------------------------------------
function matchList(fixtures, teamId) {
  const nodes = [];
  groupByDay(fixtures).forEach((group) => {
    nodes.push(text("div", { className: "day-heading" }, group.label));
    group.items.forEach((fx) => nodes.push(FixtureCard(fx, { teamId, showLeague: true })));
  });
  return h("div", { className: "fixture-list" }, nodes);
}

function matchSections(fixtures, teamId) {
  const next = fixtures.filter((fx) => !resultFor(fx, teamId)).sort(byTime);
  const last = fixtures.filter((fx) => resultFor(fx, teamId)).sort(byTime).reverse();
  const nodes = [];
  if (next.length) { const { root: s, body } = sectionShell("Upcoming"); body.appendChild(matchList(next, teamId)); nodes.push(s); }
  if (last.length) { const { root: s, body } = sectionShell("Results"); body.appendChild(matchList(last, teamId)); nodes.push(s); }
  return nodes;
}

// A chosen past season: every match of that season, filterable by competition.
function loadSeasonMatches(id, season) {
  return getTeamSeasonFixtures(id, season).then((rows) => {
    if (!rows.length) return emptyNode("No fixtures are available for this season.");
    const competitions = [];
    rows.forEach((fx) => {
      if (fx.league?.id != null && !competitions.some((c) => c.id === String(fx.league.id))) competitions.push({ id: String(fx.league.id), label: fx.league.name });
    });
    const root = h("div", { className: "entity-page-inner" });
    const list = h("div", { className: "entity-page-inner" });
    const show = (competitionId) => {
      const visible = competitionId === "all" ? rows : rows.filter((fx) => String(fx.league?.id) === competitionId);
      list.replaceChildren(...matchSections(visible, id));
    };
    if (competitions.length > 1) root.appendChild(pills([{ id: "all", label: "All" }, ...competitions], show, "all").node);
    root.appendChild(list);
    show("all");
    return root;
  });
}

// `last` and `next` cannot be combined in one API call, so fetch both.
function loadMatches(id, ctx) {
  if (ctx.season != null) return loadSeasonMatches(id, ctx.season);
  return Promise.allSettled([getTeamFixtures(id, { next: 10 }), getTeamFixtures(id, { last: 10 })]).then(([upcoming, recent]) => {
    if (upcoming.status === "rejected" && recent.status === "rejected") throw upcoming.reason;
    const next = upcoming.status === "fulfilled" ? [...upcoming.value].sort(byTime) : [];
    const last = recent.status === "fulfilled" ? [...recent.value].sort(byTime).reverse() : [];
    if (!next.length && !last.length) return emptyNode("No recent or upcoming fixtures are available.");

    const root = h("div", { className: "entity-page-inner" });
    if (next.length) { const { root: s, body } = sectionShell("Upcoming"); body.appendChild(matchList(next, id)); root.appendChild(s); }
    if (last.length) { const { root: s, body } = sectionShell("Results"); body.appendChild(matchList(last, id)); root.appendChild(s); }
    return root;
  });
}

// ---------------------------------------------------------------------------
// Squad
// ---------------------------------------------------------------------------
const POSITION_ORDER = ["Goalkeeper", "Defender", "Midfielder", "Attacker"];
const POSITION_LABEL = { Goalkeeper: "Goalkeepers", Defender: "Defenders", Midfielder: "Midfielders", Attacker: "Attackers" };

// players/squads returns [{ team, players: [...] }] — one object holding the
// whole squad — with `position` and `number` directly on each player.
function loadSquad(id, ctx) {
  return getTeamSquad(id).then((rows) => {
    const players = rows[0]?.players || [];
    if (!players.length) return emptyNode("Squad data is not available for this team.");

    const ages = players.map((p) => p.age).filter((a) => Number.isFinite(a));
    const average = ages.length ? (ages.reduce((a, b) => a + b, 0) / ages.length).toFixed(1) : null;

    const byPosition = new Map();
    for (const p of players) {
      const key = p.position || "Other";
      if (!byPosition.has(key)) byPosition.set(key, []);
      byPosition.get(key).push(p);
    }
    const order = [...byPosition.keys()].sort((a, b) => {
      const ia = POSITION_ORDER.indexOf(a), ib = POSITION_ORDER.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });

    const root = h("div", { className: "entity-page-inner" }, [
      ctx.season != null
        ? h("div", { className: "card info-note" }, [h("i", { "data-lucide": "info", "aria-hidden": "true" }), text("span", {}, "Squad lists are only available for the current squad. Each player's page has statistics for every season.")])
        : null,
      statTiles([["Players", players.length], ["Average age", average]]),
    ]);
    order.forEach((position) => {
      const { root: section, body } = sectionShell(POSITION_LABEL[position] || position);
      const list = [...byPosition.get(position)].sort((a, b) => (a.number ?? 999) - (b.number ?? 999));
      body.appendChild(entityList(list.map((p) => entityRow({
        image: p.photo, round: true, title: p.name, subtitle: p.age ? p.age + " years" : "",
        trailing: p.number != null ? text("span", { className: "mono entity-row-value muted" }, "#" + p.number) : null,
        onClick: () => navigate("/player/" + buildSlug(p.id, p.name)),
      }))));
      root.appendChild(section);
    });
    return root;
  });
}

// ---------------------------------------------------------------------------
// Stats (teams/statistics returns one object, or [] when there is no data)
// ---------------------------------------------------------------------------
function miniTable(head, rows) {
  const cells = (values, cls) => h("div", { className: "mini-row " + cls }, values.map((v, i) => text("span", { className: i === 0 ? "mini-label" : "mono" }, orDash(v))));
  return h("div", { className: "card mini-table" }, [cells(head, "head"), ...rows.map((r) => cells(r, ""))]);
}

const has = (v) => v && typeof v === "object" && Object.values(v).some((x) => x != null && x !== "");

function recordSection(s) {
  const f = s.fixtures;
  if (!has(f?.played)) return null;
  const row = (label, o) => [label, o?.home, o?.away, o?.total];
  return miniTable(["", "Home", "Away", "Total"], [row("Played", f.played), row("Wins", f.wins), row("Draws", f.draws), row("Losses", f.loses)]);
}

const MINUTE_KEYS = ["0-15", "16-30", "31-45", "46-60", "61-75", "76-90", "91-105", "106-120"];

function minuteChart(label, minutes) {
  if (!minutes) return null;
  const keys = MINUTE_KEYS.filter((k, i) => i < 6 || (minutes[k]?.total ?? 0) > 0);
  const totals = keys.map((k) => Number(minutes[k]?.total) || 0);
  const max = Math.max(...totals, 0);
  if (max === 0) return null;
  return h("div", { className: "card minute-chart" }, [
    text("span", { className: "section-kicker" }, label),
    h("div", { className: "minute-bars" }, keys.map((key, i) => h("div", { className: "minute-col" }, [
      text("span", { className: "mono minute-value" }, totals[i]),
      h("span", { className: "minute-bar", style: { height: Math.max(4, (totals[i] / max) * 72) + "px" } }),
      text("span", { className: "minute-label" }, key),
    ]))),
  ]);
}

function goalsSection(s) {
  const g = s.goals;
  const scored = g?.for?.total?.total, conceded = g?.against?.total?.total;
  const tiles = statTiles([["Scored", scored], ["Conceded", conceded], ["Scored per game", g?.for?.average?.total], ["Conceded per game", g?.against?.average?.total]]);
  const nodes = [tiles, minuteChart("Goals scored by minute", g?.for?.minute), minuteChart("Goals conceded by minute", g?.against?.minute)].filter(Boolean);
  return nodes.length ? h("div", { className: "entity-page-inner" }, nodes) : null;
}

function sheetsSection(s) {
  const clean = s.clean_sheet, failed = s.failed_to_score;
  const rows = [];
  if (has(clean)) rows.push(["Clean sheets", clean.home, clean.away, clean.total]);
  if (has(failed)) rows.push(["Failed to score", failed.home, failed.away, failed.total]);
  return rows.length ? miniTable(["", "Home", "Away", "Total"], rows) : null;
}

function biggestSection(s) {
  const b = s.biggest;
  if (!b) return null;
  return kvCard([
    ["Longest winning run", b.streak?.wins], ["Longest unbeaten draws", b.streak?.draws], ["Longest losing run", b.streak?.loses],
    ["Biggest home win", b.wins?.home], ["Biggest away win", b.wins?.away],
    ["Heaviest home defeat", b.loses?.home], ["Heaviest away defeat", b.loses?.away],
  ]);
}

function formationsSection(s) {
  const list = (s.lineups || []).filter((l) => l?.formation && l.played > 0).sort((a, b) => b.played - a.played).slice(0, 6);
  if (!list.length) return null;
  const max = list[0].played;
  return h("div", { className: "card formation-card" }, list.map((l) =>
    h("div", { className: "formation-row" }, [
      text("span", { className: "mono formation-name" }, l.formation),
      h("span", { className: "formation-track" }, [h("span", { style: { width: (l.played / max) * 100 + "%" } })]),
      text("span", { className: "mono formation-count" }, l.played),
    ])
  ));
}

function sumMinutes(obj) {
  return obj ? Object.values(obj).reduce((total, m) => total + (Number(m?.total) || 0), 0) : null;
}

function disciplineSection(s) {
  const tiles = statTiles([["Yellow cards", sumMinutes(s.cards?.yellow)], ["Red cards", sumMinutes(s.cards?.red)], ["Penalties scored", s.penalty?.scored?.total], ["Penalties missed", s.penalty?.missed?.total]]);
  return tiles;
}

function renderTeamStats(data) {
  const s = Array.isArray(data) ? data[0] : data;
  if (!s || !s.fixtures) return emptyNode("Team statistics are not available for this season.");

  const root = h("div", { className: "entity-page-inner" });
  const add = (title, node) => {
    if (!node) return;
    const { root: section, body } = sectionShell(title);
    body.appendChild(node);
    root.appendChild(section);
  };
  const form = formChips(s.form, 10);
  add("Form", form ? h("div", { className: "card form-strip" }, [text("span", { className: "muted-copy" }, "Last results, oldest to latest"), form]) : null);
  add("Record", recordSection(s));
  add("Goals", goalsSection(s));
  add("Clean sheets and scoring", sheetsSection(s));
  add("Biggest results", biggestSection(s));
  add("Formations used", formationsSection(s));
  add("Cards and penalties", disciplineSection(s));
  return root.children.length ? root : emptyNode("Team statistics are not available for this season.");
}

// Statistics are per competition + season: the domestic league by default, with
// pills to switch when the club played in more than one that season.
function loadStats(id, contextPromise, ctx) {
  return contextPromise
    .then((base) => {
      const season = ctx.season ?? base.season;
      const competitions = ctx.season == null ? Promise.resolve(base.rows) : getTeamLeaguesForSeason(id, ctx.season);
      return competitions.then((rows) => ({ season, rows: (rows || []).filter((r) => r?.league?.id) }));
    })
    .then(({ season, rows }) => {
      if (!rows.length || season == null) return emptyNode("Team statistics need a league, and none was found for this club.");
      const preferred = rows.find((r) => r.league.id === ctx.competition) || rows.find((r) => r.league.type === "League") || rows[0];

      const root = h("div", { className: "entity-page-inner" });
      const host = h("div", { className: "entity-page-inner" });
      const show = (leagueId) => {
        ctx.competition = leagueId;
        host.replaceChildren(skeletonFor("stats"));
        getTeamStatistics(id, leagueId, season)
          .then((data) => { if (ctx.competition === leagueId) host.replaceChildren(renderTeamStats(data)); })
          .catch((error) => { if (ctx.competition === leagueId) host.replaceChildren(errorNode(safeMessage(error))); });
      };
      if (rows.length > 1) {
        root.appendChild(pills(rows.map((r) => ({ id: String(r.league.id), label: r.league.name })), (value) => show(Number(value)), String(preferred.league.id)).node);
      }
      root.appendChild(host);
      show(preferred.league.id);
      return root;
    });
}
