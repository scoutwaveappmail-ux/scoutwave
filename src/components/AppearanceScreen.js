import { h, text } from "../utils/h.js";
import { PageHeader } from "./PageHeader.js";

const OPTIONS = [
  { id: "system", title: "System", subtitle: "Follows your phone" },
  { id: "light", title: "Light", subtitle: "Always light" },
  { id: "dark", title: "Dark", subtitle: "Always dark" },
];

// A little picture of the app in that mode (System shows both halves), so the choice is seen, not read.
const swatch = (id) => h("span", { className: "mode-swatch mode-" + id, "aria-hidden": "true" }, [
  h("span", { className: "mode-bar" }), h("span", { className: "mode-line" }), h("span", { className: "mode-line short" }), h("span", { className: "mode-pill" }),
]);

export function AppearanceScreen({ current, fxActive = "", onSelect, onBack }) {

  return h("main", { className: "screen language-screen" }, [
    PageHeader({ title: "Appearance", onBack }),
    text("div", { className: "profile-section-label" }, "Mode"),
    h("div", { className: "mode-grid", role: "radiogroup", "aria-label": "Mode" }, OPTIONS.map((opt) =>
      h("button", { type: "button", role: "radio", "aria-checked": String(opt.id === current), className: "mode-card" + (opt.id === current ? " selected" : ""), onClick: () => onSelect(opt.id) }, [
        swatch(opt.id),
        text("strong", {}, opt.title),
        text("small", {}, opt.subtitle),
      ])
    )),

  ]);
}
