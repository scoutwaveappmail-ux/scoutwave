import { h, text } from "../utils/h.js";
import { generateShareImage, canShareFiles, shareImageFile, downloadImageFile } from "../share/shareImage.js";
import { showToast } from "../toast.js";
import { createSheet } from "./Sheet.js";
import { buildSlug } from "../utils/slug.js";
import { safeMessage } from "../utils/errors.js";

const TITLES = { match: "Share match", player: "Share player", club: "Share club", venue: "Share venue", league: "Share league", recap: "Share recap", article: "Share story" };

// The drawer itself (drag to dismiss, Escape, Back button, focus handling) lives in Sheet.js.
// #share-sheet-root sits outside #root (like #toast-root), so App.js's full re-render on every
// store change can't tear the drawer down mid-generation.

// Our own page for what is being shared, and a one-line caption to go with the picture.
function linkFor(type, data) {
  const id = (n) => (n != null ? n : "");
  switch (type) {
    case "match": return data?.fixture?.id ? `/match/${data.fixture.id}` : "";
    case "player": return data?.player?.id ? `/player/${buildSlug(data.player.id, data.player.name || "player")}` : "";
    case "club": return data?.team?.id ? `/club/${buildSlug(data.team.id, data.team.name || "club")}` : "";
    case "venue": return data?.id ? `/venue/${buildSlug(data.id, data.name || "venue")}` : "";
    case "league": return data?.league?.id ? `/league/${buildSlug(data.league.id, data.league.name || "league")}` : "";
    case "recap": return "/recap";
    case "article": return data?.path || "";
    default: return id("");
  }
}

function captionFor(type, data) {
  if (type === "match") {
    const home = data?.teams?.home?.name, away = data?.teams?.away?.name;
    if (!home || !away) return "Football on Scoutwave";
    const status = data?.fixture?.status?.short;
    const scored = data?.goals?.home != null && data?.goals?.away != null && status && status !== "NS" && status !== "TBD";
    return scored ? `${home} ${data.goals.home}\u2013${data.goals.away} ${away}` : `${home} v ${away}`;
  }
  if (type === "article") return data?.title || "Football news on Scoutwave";
  const name = data?.player?.name || data?.team?.name || data?.name || data?.league?.name;
  return name ? `${name} on Scoutwave` : "Football on Scoutwave";
}

// Where a link can be sent. Each opens that service's own share address in a new tab.
const TARGETS = [
  ["WhatsApp", "message-square", (u, t) => `https://wa.me/?text=${encodeURIComponent(t + " " + u)}`],
  ["Telegram", "arrow-up-right", (u, t) => `https://t.me/share/url?url=${encodeURIComponent(u)}&text=${encodeURIComponent(t)}`],
  ["X", "twitter", (u, t) => `https://twitter.com/intent/tweet?url=${encodeURIComponent(u)}&text=${encodeURIComponent(t)}`],
  ["Facebook", "globe", (u) => `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(u)}`],
  ["Email", "mail", (u, t) => `mailto:?subject=${encodeURIComponent(t)}&body=${encodeURIComponent(u)}`],
];

const tile = (name, icon, props, tag = "button") => h(tag, { className: "share-tile", ...(tag === "button" ? { type: "button" } : {}), ...props }, [h("i", { "data-lucide": icon, "aria-hidden": "true" }), text("span", {}, name)]);

function linkTiles(share) {
  if (!share.url) return [];
  return [
    tile("Copy link", "link", { onClick: async () => {
      try { await navigator.clipboard.writeText(share.url); showToast("Link copied", "success"); } catch { showToast("Couldn't copy the link", "error"); }
    } }),
    ...TARGETS.map(([name, icon, to]) => tile(name, icon, { href: to(share.url, share.text), target: "_blank", rel: "noopener noreferrer" }, "a")),
  ];
}

// The picture card, made after the panel is already usable.
function pictureArea(type, data, extra, sheet, share) {
  const area = h("div", { className: "share-picture" });
  let url = null;
  const run = () => {
    area.replaceChildren(h("span", { className: "spinner share-sheet-spinner", role: "status", "aria-label": "Preparing your picture" }));
    generateShareImage(type, data, extra).then((blob) => {
      if (sheet.closed) return;
      url = URL.createObjectURL(blob);
      area.replaceChildren(
        h("img", { className: "share-sheet-preview", src: url, alt: "" }),
        h("div", { className: "share-picture-actions" }, [
          tile("Save picture", "download", { onClick: () => { downloadImageFile(blob, type); showToast("Image saved", "success"); } }),
          canShareFiles() ? tile("Send picture", "share-2", { onClick: async () => {
            try { await shareImageFile(blob, type, share); } catch (error) { if (error?.name !== "AbortError") showToast("Couldn't send the picture. Save it instead.", "error"); }
          } }) : null,
        ]),
      );
    }).catch((error) => {
      if (sheet.closed) return;
      area.replaceChildren(text("p", {}, safeMessage(error, "Couldn't create the picture.")), h("button", { type: "button", className: "secondary-button", onClick: run }, "Try again"));
    });
  };
  run();
  return { area, dispose: () => { if (url) URL.revokeObjectURL(url); } };
}

// A standalone header share button (pairs with utils/ui.js's
// favoriteStarButton via headerActions). data/extra: see openShareSheet below.
export function shareButton(type, data, extra) {
  return h("button", { type: "button", className: "icon-button share-header-button", "aria-label": TITLES[type] || "Share", onClick: () => openShareSheet(type, data, extra) }, [
    h("i", { "data-lucide": "share-2" }),
  ]);
}

// data/extra: whatever the calling page already has in memory for this
// entity — see src/share/cards.js for the exact shape each type expects.
// Never fetches anything itself, so opening the sheet never costs an API call
// beyond what the page already made to render itself.
export function openShareSheet(type, data, extra) {
  const sheet = createSheet({ title: TITLES[type] || "Share", label: TITLES[type] || "Share" });
  const path = linkFor(type, data);
  const share = { title: captionFor(type, data), text: captionFor(type, data) + " | Scoutwave", url: path ? location.origin + path : "" };
  const picture = type === "article" ? null : pictureArea(type, data, extra, sheet, share); // stories are shared as links only
  sheet.setBody(h("div", { className: "share-sheet-body" }, [
    text("p", { className: "share-caption" }, share.title),
    h("div", { className: "share-tiles" }, linkTiles(share)),
    picture?.area,
  ]), picture?.dispose);
}
