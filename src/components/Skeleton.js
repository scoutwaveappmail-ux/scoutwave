import { h } from "../utils/h.js";

// ============================================================================
// Loading-state system
//
//   1. Primitives       Skeleton(), SkeletonImage()
//   2. Layout presets   SkeletonRow / List / MatchList / Cards / Tiles / Hero /
//                       Table / Stats / Lineup / MatchHero / SeasonBar / Page
//   3. Lookup           skeletonFor("table") -> preset by name (used by the
//                       tabbed pages and sections so each loading state matches
//                       the layout that replaces it)
//
// All visuals live in the "Skeleton system" block of theme.css (tokens
// --sk-base / --sk-shine, so light and dark themes share one implementation).
// Presets are decorative: aria-hidden, and the container that hosts them sets
// aria-busy while it loads.
// ============================================================================

// Tracks which image URLs have successfully loaded at least once. Every
// store.setState rebuilds the whole DOM tree (see App.js render()), so an
// already-loaded avatar gets a brand-new <img> element on every unrelated
// re-render — without this cache, that would flash the skeleton again each
// time, even though the browser already has the image and loads it near-
// instantly. Checking this cache lets an already-seen image skip the
// skeleton entirely, while one still genuinely in flight keeps showing it
// uninterrupted until its own load/error event fires.
const loadedSrcs = new Set();

// ---------------------------------------------------------------------------
// 1. Primitives
// ---------------------------------------------------------------------------

// Generic placeholder. Give it real dimensions via style (legacy API, still
// used for one-off shapes): Skeleton({ style: { width: "60%", height: "12px" } })
export function Skeleton({ style = {}, className = "" } = {}) {
  return h("div", { className: ("skeleton " + className).trim(), style: { display: "block", ...style } });
}

export const line = (width, size = "") => h("span", { className: ("skeleton sk-line " + size).trim(), style: { width } });
export const block = (className, style) => h("span", { className: "skeleton " + className, style });

// Image-specific skeleton: shows the shimmer placeholder until the real
// image has fully loaded, then swaps to it — and skips the shimmer
// entirely on repeat mounts of a URL that's already loaded successfully.
export function SkeletonImage({ src, alt = "", size = 64, radius = "50%" }) {
  const alreadyLoaded = loadedSrcs.has(src);

  const wrapper = h("div", { style: { position: "relative", width: `${size}px`, height: `${size}px`, flexShrink: "0", borderRadius: radius } });

  const skeleton = h("div", {
    className: "skeleton",
    style: { position: "absolute", inset: "0", borderRadius: radius, display: alreadyLoaded ? "none" : "block" },
  });

  const img = h("img", {
    src,
    alt,
    style: {
      position: "absolute",
      inset: "0",
      width: "100%",
      height: "100%",
      objectFit: "cover",
      borderRadius: radius,
      opacity: alreadyLoaded ? "1" : "0",
      transition: alreadyLoaded ? "none" : "opacity 0.2s ease",
    },
    onLoad: () => {
      loadedSrcs.add(src);
      img.style.opacity = "1";
      skeleton.style.display = "none";
    },
    onError: () => {
      // fall back to a plain empty circle rather than a broken-image icon
      skeleton.style.display = "none";
    },
  });

  wrapper.appendChild(skeleton);
  wrapper.appendChild(img);
  return wrapper;
}

// ---------------------------------------------------------------------------
// 2. Layout presets
// ---------------------------------------------------------------------------
export const decorative = (node) => { node.setAttribute("aria-hidden", "true"); return node; };

// The chips of a match's prediction while it isn't ready: same size as the real ones, so nothing jumps.
export const predictionChips = () => [1, 2, 3].map(() => block("ps-sk"));

// One list row: avatar + text lines (+ trailing value).
export function SkeletonRow({ avatar = "square", lines = 2, trailing = false } = {}) {
  const widths = ["58%", "36%", "44%"];
  return h("div", { className: "sk-row" }, [
    avatar === "none" ? null : block("sk-avatar" + (avatar === "round" ? " round" : "")),
    h("span", { className: "sk-row-copy" }, Array.from({ length: lines }, (_, i) => line(widths[i % widths.length], i ? "sm" : ""))),
    trailing ? block("sk-line sk-trailing") : null,
  ]);
}

// Grouped card of rows (leagues, squad, transfers, search results...).
export function SkeletonList({ rows = 4, avatar = "square", lines = 2, trailing = false } = {}) {
  return decorative(h("div", { className: "card sk-list" }, Array.from({ length: rows }, () => SkeletonRow({ avatar, lines, trailing }))));
}

// Home / favourites: league cards holding match rows.
export function SkeletonMatchList({ leagues = 2, rows = 3 } = {}) {
  const teamRow = (width) => h("span", { className: "sk-team" }, [block("sk-avatar sm"), line(width)]);
  const league = (count) => h("section", { className: "card sk-league" }, [
    h("header", { className: "sk-league-head" }, [block("sk-avatar sm"), line("38%"), block("sk-pill")]),
    ...Array.from({ length: count }, (_, i) => h("div", { className: "sk-match-row" }, [
      line("34px", "sm"),
      h("span", { className: "sk-teams" }, [teamRow(i % 2 ? "52%" : "64%"), teamRow(i % 2 ? "60%" : "46%")]),
    ])),
  ]);
  return decorative(h("div", { className: "sk-matches" }, Array.from({ length: leagues }, (_, i) => league(i === 0 ? rows : Math.max(2, rows - 1)))));
}

// Stand-alone content cards (fixtures, predictions, form...).
export function SkeletonCards({ count = 2 } = {}) {
  return decorative(h("div", { className: "sk-cards" }, Array.from({ length: count }, () =>
    h("div", { className: "card sk-card" }, [line("30%", "sm"), line("78%", "lg"), line("52%")])
  )));
}

export function SkeletonMatchHero() {
  return decorative(h("div", { className: "sk-match-hero" }, [
    line("38%", "sm"),
    h("div", { className: "sk-scoreboard" }, [
      h("span", { className: "sk-side" }, [block("sk-crest"), line("70%")]),
      block("sk-score"),
      h("span", { className: "sk-side" }, [block("sk-crest"), line("70%")]),
    ]),
  ]));
}

// "Season  2025/26" bar while the season list loads.
export function SkeletonSeasonBar() {
  return decorative(h("div", { className: "season-bar sk-season" }, [line("64px"), line("74px")]));
}

// Whole-screen fallback (lazy screens): nav bar, title, a card and a list.
export function SkeletonPage() {
  return decorative(h("div", { className: "sk-page" }, [
    h("div", { className: "sk-nav" }, [line("54px"), line("84px", "lg"), h("span")]),
    h("div", { className: "sk-page-body" }, [line("46%", "xl"), SkeletonCards({ count: 1 }), SkeletonList({ rows: 3 })]),
  ]));
}
