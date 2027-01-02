import { h } from "../utils/h.js";

// Premium tick: blue, red (Pro) or gold (Pro Plus).
export const badgeTier = ({ isPro, isProPlus } = {}) => (isProPlus ? "gold" : isPro ? "red" : "blue");
export function VerifiedBadge({ size = 18, tier = "blue" } = {}) {
  return h("svg", { className: "verified-badge", viewBox: "0 0 24 24", width: String(size), height: String(size), role: "img", "aria-label": "Verified", fill: tier === "gold" ? "#f5a800" : tier === "red" ? "#ff3b30" : "#1d9bf0" }, [
    h("path", { d: "M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.78 4.78 4 4 0 0 1-6.74 0 4 4 0 0 1-4.78-4.78 4 4 0 0 1 0-6.75Z" }),
    h("path", { d: "m9 12 2 2 4-4", fill: "none", stroke: "#fff", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" }),
  ]);
}
