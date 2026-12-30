// Adsterra ads. Each ad runs in its own sandboxed frame, because ad code is third-party code:
//  - never allow-same-origin: the frame comes from the app's own domain, so without this limit ad code could
//    read the sign-in token and change the page;
//  - allow-popups(-to-escape-sandbox): so a tap on an ad can open the advertiser's page normally;
//  - no top navigation is granted, which stops ordinary redirect ads.
// An ad never shows for Premium members, or when the "ads" switch is off in the admin dashboard
// (Remote config > Flags). It is always labelled, and its height is reserved so nothing jumps when it loads.
import { h, text } from "../utils/h.js";
import { store } from "../store.js";
import { isFeatureOn } from "../features.js";
import { pickUnit, frameUrl, AD_UNITS } from "../ads.js";

const SANDBOX = "allow-scripts allow-popups allow-popups-to-escape-sandbox";

export const adsAllowed = () => isFeatureOn("ads") && !store.getState().isVip;

// An ad frame that could not load its ad asks for its space to be removed. Only a sandboxed ad frame of ours is believed.
window.addEventListener?.("message", (event) => {
  if (event.origin !== "null") return;
  const sender = [...document.querySelectorAll("iframe.ad-frame")].find((node) => node.contentWindow === event.source);
  if (event.data === "scoutwave-ad-ready") sender?.setAttribute("data-ready", "");
  if (event.data === "scoutwave-ad-failed") sender?.closest(".ad-slot, .ad-rail")?.remove();
});

// A frame that loaded without saying it is ready is showing something else (a "page not found"): close the space.
const READY_WAIT_MS = 4000;

function frame(unit) {
  const node = h("iframe", {
    className: "ad-frame",
    src: frameUrl(unit),
    width: String(unit.w),
    height: String(unit.h),
    title: "Advertisement",
    loading: "lazy",
    sandbox: SANDBOX,
    scrolling: "no",
    referrerpolicy: "strict-origin-when-cross-origin",
  });
  node.addEventListener("load", () => window.setTimeout(() => {
    if (!node.hasAttribute("data-ready")) node.closest(".ad-slot, .ad-rail")?.remove();
  }, READY_WAIT_MS));
  return node;
}

// kind: "banner" (thin strip) or "rect" (300x250 box). `width` is how much room the space has;
// it defaults to the app column minus its side padding.
export function adSlot(kind = "banner", { width } = {}) {
  if (!adsAllowed()) return null;
  const room = width ?? Math.min(window.innerWidth, parseInt(getComputedStyle(document.documentElement).getPropertyValue("--app-w"), 10) || 480) - 32;
  const unit = pickUnit(kind, room);
  if (!unit) return null;
  return h("aside", { className: "ad-slot ad-" + kind, "aria-label": "Advertisement" }, [
    text("span", { className: "ad-label" }, "Ad"),
    h("div", { className: "ad-box", style: { width: unit.w + "px", height: unit.h + "px" } }, [frame(unit)]),
  ]);
}

// Tall units in the empty space beside the app column, on screens wide enough to have it (see .ad-rail in theme.css).
// They live in their own container outside #root, created once, so the app re-drawing a screen never reloads them
// (moving a frame in the page reloads its ad, which would count extra views). Nothing loads on narrower screens.
const RAIL_QUERY = "(min-width:1360px) and (min-height:660px)";
let railHost = null;

function rail(side, unit) {
  return h("aside", { className: "ad-rail ad-rail-" + side, "aria-label": "Advertisement" }, [
    text("span", { className: "ad-label" }, "Ad"),
    h("div", { className: "ad-box", style: { width: unit.w + "px", height: unit.h + "px" } }, [frame(unit)]),
  ]);
}

// Call after every render. `quiet` hides them on screens where an ad would be out of place.
export function syncAdRails(quiet = false) {
  const wanted = adsAllowed() && !!window.matchMedia?.(RAIL_QUERY).matches;
  if (!wanted) { railHost?.remove(); railHost = null; return; } // switched off, Premium, or a narrow window
  if (!railHost) {
    railHost = h("div", { id: "ad-rails" }, [rail("left", AD_UNITS.tower160x300), rail("right", AD_UNITS.tower160x600)]);
    document.body.appendChild(railHost);
  }
  railHost.hidden = !!quiet;
}
