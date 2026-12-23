// Loading layouts only the on-demand screens need, kept out of the startup code.
import { h } from "../utils/h.js";
import { line, block, decorative, SkeletonList, SkeletonMatchList, SkeletonCards } from "./Skeleton.js";

// Big-number tiles.
export function SkeletonTiles({ count = 4 } = {}) {
  return decorative(h("div", { className: "sk-tiles", "data-count": String(count) }, Array.from({ length: count }, () =>
    h("div", { className: "card sk-tile" }, [line("52%", "xl"), line("70%", "sm")])
  )));
}

// Entity header: crest / photo, title, meta.
export function SkeletonHero({ shape = "crest" } = {}) {
  return decorative(h("div", { className: "sk-hero" }, [block("sk-hero-img " + shape), line("52%", "lg"), line("32%", "sm")]));
}

// League table.
export function SkeletonTable({ rows = 8 } = {}) {
  return decorative(h("div", { className: "card sk-table" }, [
    h("div", { className: "sk-table-head" }, [line("100%", "sm")]),
    ...Array.from({ length: rows }, () => h("div", { className: "sk-table-row" }, [
      line("14px", "sm"), block("sk-avatar sm"), line("46%"), h("span", { className: "sk-table-nums" }, [line("18px", "sm"), line("18px", "sm"), line("22px", "sm")]),
    ])),
  ]));
}

// Label + bar rows (match statistics, formations).
export function SkeletonStats({ rows = 5 } = {}) {
  return decorative(h("div", { className: "card sk-stats" }, Array.from({ length: rows }, () =>
    h("div", { className: "sk-stat" }, [h("span", { className: "sk-stat-labels" }, [line("22px", "sm"), line("34%", "sm"), line("22px", "sm")]), block("sk-bar")])
  )));
}

// Lineups: team bar, pitch, team bar.
export function SkeletonLineup() {
  return decorative(h("div", { className: "card sk-lineup" }, [
    h("div", { className: "sk-lineup-bar" }, [block("sk-avatar sm"), line("36%"), line("18%", "sm")]),
    block("sk-pitch"),
    h("div", { className: "sk-lineup-bar" }, [block("sk-avatar sm"), line("36%"), line("18%", "sm")]),
  ]));
}

// Match scoreboard: two crests around the score.
// Crest grid (clubs of a league).
export function SkeletonClubGrid({ count = 6 } = {}) {
  return decorative(h("div", { className: "sk-clubs" }, Array.from({ length: count }, () =>
    h("div", { className: "card sk-club" }, [block("sk-avatar"), line("70%", "sm")])
  )));
}

// ---------------------------------------------------------------------------
// 3. Lookup by name
// ---------------------------------------------------------------------------
const PRESETS = {
  list: () => SkeletonList({ rows: 5 }),
  rows: () => SkeletonList({ rows: 2 }),
  row: () => SkeletonList({ rows: 1 }),
  people: () => SkeletonList({ rows: 5, avatar: "round" }),
  peopleFew: () => SkeletonList({ rows: 3, avatar: "round" }),
  person: () => SkeletonList({ rows: 1, avatar: "round" }),
  clubs: () => SkeletonClubGrid({ count: 6 }),
  card: () => SkeletonCards({ count: 1 }),
  cards: () => SkeletonCards({ count: 3 }),
  summary: () => SkeletonCards({ count: 2 }),
  tiles: () => SkeletonTiles({ count: 4 }),
  hero: () => SkeletonHero(),
  matches: () => SkeletonMatchList({ leagues: 2, rows: 3 }),
  table: () => SkeletonTable({ rows: 8 }),
  stats: () => SkeletonStats({ rows: 6 }),
  pitch: () => SkeletonLineup(),
  overview: () => h("div", { className: "sk-stack", "aria-hidden": "true" }, [SkeletonHero(), SkeletonTiles({ count: 4 }), SkeletonList({ rows: 2 })]),
  playerOverview: () => h("div", { className: "sk-stack", "aria-hidden": "true" }, [SkeletonHero({ shape: "round" }), SkeletonList({ rows: 1 }), SkeletonTiles({ count: 5 })]),
};

export function skeletonFor(kind = "list") {
  const make = PRESETS[kind] || PRESETS.list;
  return make();
}
