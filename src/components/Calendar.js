// Scoutwave's match day picker, in the app's own drawer (drag it down to close). Swipe the dates sideways to change
// month. Days are whole day numbers built with UTC arithmetic, so clock changes can never shift a day.
import { h, text } from "../utils/h.js";
import { createSheet } from "./Sheet.js";

const dayNumber = (y, m, d) => Date.UTC(y, m, d) / 86400000;
const todayNumber = () => { const t = new Date(); return dayNumber(t.getFullYear(), t.getMonth(), t.getDate()); };
const asDate = (n) => new Date(n * 86400000);
const label = (n, options) => asDate(n).toLocaleDateString("en-GB", { timeZone: "UTC", ...options });
const KEYS = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

export function openCalendar({ selectedOffset, onSelect }) {
  const today = todayNumber(), selected = today + selectedOffset;
  let year = asDate(selected).getUTCFullYear(), month = asDate(selected).getUTCMonth();
  let picked = null, swipe = null;

  // The day is handed over after the drawer has gone, so the page change doesn't fight its Back-button entry.
  const sheet = createSheet({ title: "Choose a day", label: "Choose a match day", onClose: () => { if (picked != null) onSelect(picked - today); } });
  const pick = (n) => { picked = n; sheet.close(); };

  const title = h("strong", { className: "md-month", "aria-live": "polite" });
  const grid = h("div", { className: "md-grid" });
  const show = (y, m) => { const next = new Date(Date.UTC(y, m, 1)); year = next.getUTCFullYear(); month = next.getUTCMonth(); draw(); };
  const arrow = (by, name, icon) => h("button", { type: "button", className: "md-arrow", "aria-label": name, onClick: () => show(year, month + by) }, [h("i", { "data-lucide": icon })]);

  function draw() {
    const first = dayNumber(year, month, 1);
    const blanks = (asDate(first).getUTCDay() + 6) % 7; // weeks start on Monday
    const length = dayNumber(year, month + 1, 1) - first;
    title.textContent = label(first, { month: "long", year: "numeric" });
    grid.style.transform = "";
    grid.replaceChildren(...Array.from({ length: 42 }, (_, i) => { // always six weeks, so the drawer never changes height
      const n = first + i - blanks;
      if (i < blanks || n >= first + length) return h("span", { className: "md-blank" });
      return h("button", {
        type: "button", "data-day": n, tabindex: "-1",
        className: "md-day" + (n === today ? " today" : "") + (n === selected ? " selected" : ""),
        "aria-label": label(n, { weekday: "long", day: "numeric", month: "long", year: "numeric" }),
        "aria-pressed": String(n === selected),
        "aria-current": n === today ? "date" : null,
        onClick: () => pick(n),
      }, String(asDate(n).getUTCDate()));
    }));
    (grid.querySelector(`[data-day="${selected}"]`) || grid.querySelector("[data-day]"))?.setAttribute("tabindex", "0");
  }

  grid.addEventListener("keydown", (e) => {
    const by = KEYS[e.key], from = Number(e.target?.getAttribute?.("data-day"));
    if (!by || !from) return;
    e.preventDefault();
    const to = from + by;
    if (asDate(to).getUTCMonth() !== month) show(asDate(to).getUTCFullYear(), asDate(to).getUTCMonth());
    grid.querySelector(`[data-day="${to}"]`)?.focus();
  });

  // The dates follow the finger sideways. A sideways drag is kept from the drawer's own pull-down.
  grid.addEventListener("touchstart", (e) => { swipe = { x: e.touches[0].clientX, y: e.touches[0].clientY, dx: 0, side: null }; }, { passive: true });
  grid.addEventListener("touchmove", (e) => {
    if (!swipe) return;
    const dx = e.touches[0].clientX - swipe.x, dy = e.touches[0].clientY - swipe.y;
    if (swipe.side === null && Math.max(Math.abs(dx), Math.abs(dy)) > 6) swipe.side = Math.abs(dx) > Math.abs(dy);
    if (!swipe.side) return;
    e.stopPropagation();
    swipe.dx = dx;
    grid.style.transform = `translateX(${dx}px)`;
  }, { passive: true });
  const release = () => {
    const dx = swipe?.side ? swipe.dx : 0;
    swipe = null;
    if (Math.abs(dx) > 50) show(year, month + (dx > 0 ? -1 : 1)); else grid.style.transform = "";
  };
  grid.addEventListener("touchend", release);
  grid.addEventListener("touchcancel", release);

  const shortcut = (name, n) => h("button", { type: "button", className: "md-quick" + (n === selected ? " selected" : ""), onClick: () => pick(n) }, [text("span", {}, name), text("small", {}, label(n, { day: "numeric", month: "short" }))]);

  draw();
  sheet.setBody(h("div", { className: "md-body" }, [
    h("div", { className: "md-quicks" }, [shortcut("Yesterday", today - 1), shortcut("Today", today), shortcut("Tomorrow", today + 1)]),
    h("div", { className: "md-head" }, [arrow(-1, "Previous month", "chevron-left"), title, arrow(1, "Next month", "chevron-right")]),
    h("div", { className: "md-week", "aria-hidden": "true" }, ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => text("span", {}, d))),
    h("div", { className: "md-window" }, [grid]),
  ]));
}
