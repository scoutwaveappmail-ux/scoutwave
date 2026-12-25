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

const PERF_OPTIONS = [
  { id: "auto", icon: "smartphone", title: "Automatic", subtitle: "Lighter mode on low-memory phones and data saver" },
  { id: "on", icon: "zap", title: "Lighter mode", subtitle: "Smoothest on older phones, uses less battery" },
  { id: "off", icon: "sparkles", title: "Full effects", subtitle: "Blur, animations and all theme effects" },
];

export function AppearanceScreen({ current, perfMode = "auto", onPerfMode = () => {}, fxActive = "", onSelect, onBack }) {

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

    text("div", { className: "profile-section-label" }, "Performance"),
    h("section", { className: "selection-list card" }, PERF_OPTIONS.map((opt) =>
      h("button", { type: "button", className: "selection-row appearance-row", onClick: () => onPerfMode(opt.id) }, [
        h("i", { "data-lucide": opt.icon }),
        h("span", { className: "appearance-copy" }, [text("span", {}, opt.title), text("small", {}, opt.subtitle)]),
        opt.id === perfMode ? h("i", { "data-lucide": "check" }) : null,
      ])
    )),
    text("p", { className: "screen-note" }, "Lighter mode removes blur and animated effects and refreshes less often. Phones with 2 GB of memory or less need it to stay smooth."),
  ]);
}
