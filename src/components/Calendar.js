// Scoutwave's own matchday calendar, shown as a bottom sheet. Weekends are banded because that's when most football
// is played. Days are whole day numbers built from the calendar date (UTC arithmetic), so clock changes can never
// shift a day.
import { h, text } from "../utils/h.js";

const dayNumber = (y, m, d) => Date.UTC(y, m, d) / 86400000;
const todayNumber = () => { const t = new Date(); return dayNumber(t.getFullYear(), t.getMonth(), t.getDate()); };
const asDate = (n) => new Date(n * 86400000);
const label = (n, options) => asDate(n).toLocaleDateString("en-GB", { timeZone: "UTC", ...options });
const relative = (diff) => (diff === 0 ? "Today" : diff === 1 ? "Tomorrow" : diff === -1 ? "Yesterday" : diff > 0 ? `In ${diff} days` : `${-diff} days ago`);
const KEYS = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

export function openCalendar({ selectedOffset, onSelect }) {
  const today = todayNumber(), selected = today + selectedOffset;
  let year = asDate(selected).getUTCFullYear(), month = asDate(selected).getUTCMonth();
  let choosingMonth = false, swipe = null, slide = "";

  const view = h("div", { className: "cal-view" });
  const title = h("button", { type: "button", className: "cal-title", "aria-live": "polite", onClick: () => { choosingMonth = !choosingMonth; draw(); } });
  const close = () => { window.removeEventListener("popstate", close); dialog.remove(); };
  const pick = (n) => { close(); onSelect(n - today); };
  const show = (y, m) => { const next = new Date(Date.UTC(y, m, 1)); year = next.getUTCFullYear(); month = next.getUTCMonth(); };
  const step = (by) => { slide = by > 0 ? "next" : "prev"; if (choosingMonth) show(year + by, month); else show(year, month + by); draw(); };
  const arrow = (by, name) => h("button", { type: "button", className: "cal-arrow " + (by < 0 ? "prev" : "next"), "aria-label": name, onClick: () => step(by) }, h("span", { "aria-hidden": "true" }));

  const dayButton = (n) => h("button", {
    type: "button",
    className: "cal-day" + (asDate(n).getUTCMonth() !== month ? " outside" : "") + (n === today ? " today" : "") + (n === selected ? " selected" : ""),
    "data-day": n,
    "aria-label": label(n, { weekday: "long", day: "numeric", month: "long", year: "numeric" }),
    "aria-pressed": n === selected,
    tabindex: "-1",
    "aria-current": n === today ? "date" : null,
    onClick: () => pick(n),
  }, String(asDate(n).getUTCDate()));

  function monthGrid() {
    return h("div", { className: "cal-months" }, Array.from({ length: 12 }, (_, m) => h("button", {
      type: "button",
      className: "cal-month" + (m === month ? " selected" : "") + (m === asDate(today).getUTCMonth() && year === asDate(today).getUTCFullYear() ? " today" : ""),
      onClick: () => { month = m; choosingMonth = false; draw(); },
    }, label(dayNumber(year, m, 1), { month: "short" }))));
  }

  function dayGrid() {
    const first = dayNumber(year, month, 1);
    const start = first - ((asDate(first).getUTCDay() + 6) % 7); // weeks start on Monday
    return h("div", { className: "cal-grid" }, [
      ...["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d, i) => text("span", { className: "cal-weekday" + (i > 4 ? " weekend" : ""), "aria-hidden": "true" }, d)),
      ...Array.from({ length: 42 }, (_, i) => dayButton(start + i)), // always six weeks, so the sheet never changes height
    ]);
  }

  function draw() {
    title.textContent = choosingMonth ? String(year) : label(dayNumber(year, month, 1), { month: "long", year: "numeric" });
    title.setAttribute("aria-expanded", String(choosingMonth));
    const grid = choosingMonth ? monthGrid() : dayGrid();
    if (slide) grid.classList.add("cal-slide-" + slide);
    slide = "";
    view.replaceChildren(grid);
    // One day is reachable with Tab; the arrow keys move from there.
    const stop = view.querySelector(`[data-day="${selected}"]`) || view.querySelector(`[data-day="${dayNumber(year, month, 1)}"]`);
    stop?.setAttribute("tabindex", "0");
  }

  // Arrow keys move between days, turning the page at the edge of a month.
  const onKey = (e) => {
    if ((e.key === "PageUp" || e.key === "PageDown") && !choosingMonth) { e.preventDefault(); step(e.key === "PageUp" ? -1 : 1); view.querySelector('[tabindex="0"]')?.focus(); return; }
    const by = KEYS[e.key], from = Number(e.target?.getAttribute?.("data-day"));
    if (!by || !from) return;
    e.preventDefault();
    const to = from + by;
    if (asDate(to).getUTCMonth() !== month) { show(asDate(to).getUTCFullYear(), asDate(to).getUTCMonth()); draw(); }
    view.querySelector(`[data-day="${to}"]`)?.focus();
  };

  const toSaturday = (6 - asDate(today).getUTCDay() + 7) % 7 || 7;
  const shortcut = (name, n) => h("button", { type: "button", className: "cal-chip" + (n === selected ? " selected" : ""), onClick: () => pick(n) }, [text("span", {}, name), text("small", {}, label(n, { day: "numeric", month: "short" }))]);
  // On a Friday, Saturday is already "Tomorrow", so it isn't offered twice.
  const shortcuts = [["Yesterday", today - 1], ["Today", today], ["Tomorrow", today + 1], ["Saturday", today + toSaturday]].filter(([name, n]) => name !== "Saturday" || n !== today + 1);

  const dialog = h("dialog", { className: "cal-sheet", "aria-label": "Choose a match day", onClose: close, onClick: (e) => { if (e.target === dialog) close(); } }, [
    h("div", { className: "cal-body" }, [
      h("div", { className: "cal-handle", "aria-hidden": "true" }),
      h("div", { className: "cal-hero" }, [
        h("div", {}, [
          text("strong", { className: "cal-hero-date" }, label(selected, { weekday: "long", day: "numeric", month: "long" })),
          text("span", { className: "cal-hero-when" }, relative(selectedOffset)),
        ]),
        h("button", { type: "button", className: "cal-close", "aria-label": "Close", onClick: close }, "\u00d7"),
      ]),
      h("div", { className: "cal-chips" }, shortcuts.map(([name, n]) => shortcut(name, n))),
      h("div", { className: "cal-head" }, [title, arrow(-1, "Previous"), arrow(1, "Next")]),
      view,
    ]),
  ]);
  view.addEventListener("keydown", onKey);
  // Sideways turns the page; a pull down on the top of the sheet closes it.
  dialog.addEventListener("touchstart", (e) => { swipe = { x: e.touches[0].clientX, y: e.touches[0].clientY, inView: view.contains(e.target) }; }, { passive: true });
  dialog.addEventListener("touchend", (e) => {
    if (!swipe) return;
    const dx = e.changedTouches[0].clientX - swipe.x, dy = e.changedTouches[0].clientY - swipe.y, { inView } = swipe;
    swipe = null;
    if (inView && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) step(dx > 0 ? -1 : 1);
    else if (!inView && dy > 70 && dy > Math.abs(dx)) close();
  }, { passive: true });
  draw();
  window.addEventListener("popstate", close);
  document.body.appendChild(dialog);
  dialog.showModal();
  view.querySelector('[tabindex="0"]')?.focus({ preventScroll: true });
}
