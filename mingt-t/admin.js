import { getAccessToken } from "../src/api/supabase.js";
// Scoutwave control room (/mingt-t). Plain ES module, no framework, no inline
// styles or scripts (the page's CSP forbids them). Everything that came from a
// user (feedback text, emails, names) is only ever inserted as text, never as HTML.
const API = "/api/mingt";
const $app = document.getElementById("app");
const $toasts = document.getElementById("toasts");

// ---------------------------------------------------------------- helpers
function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === "value") node.value = value;
    else if (key === "checked") node.checked = !!value;
    else node.setAttribute(key, value === true ? "" : value);
  }
  for (const child of Array.isArray(children) ? children : [children]) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

const session = {
  get token() { return sessionStorage.getItem("mingt.token"); },
  get expires() { return Number(sessionStorage.getItem("mingt.exp")) || 0; },
  set(token, exp) { sessionStorage.setItem("mingt.token", token); sessionStorage.setItem("mingt.exp", String(exp)); },
  clear() { sessionStorage.removeItem("mingt.token"); sessionStorage.removeItem("mingt.exp"); },
};

// What this browser remembers about how the control room looks (never anything sensitive).
const prefs = {
  get(key, fallback) { try { return localStorage.getItem("mingt." + key) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem("mingt." + key, value); } catch { /* private window: the choice just isn't remembered */ } },
};
function applyAppearance() {
  const root = document.documentElement, theme = prefs.get("theme", "auto");
  if (theme === "light" || theme === "dark") root.dataset.theme = theme; else delete root.dataset.theme;
  root.dataset.density = prefs.get("density", "comfortable") === "compact" ? "compact" : "comfortable";
  document.querySelector(".shell")?.classList.toggle("rail", prefs.get("rail", "0") === "1");
}
applyAppearance();

function toast(message, bad = false) {
  const node = el("div", { class: "toast" + (bad ? " bad" : ""), text: message });
  $toasts.append(node);
  setTimeout(() => node.remove(), bad ? 6000 : 3200);
}

async function api(action, payload = {}) {
  let res;
  try {
    res = await fetch(API, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(session.token ? { Authorization: "Bearer " + session.token } : {}) },
      body: JSON.stringify({ action, ...payload }),
    });
  } catch {
    throw new Error("Can't reach the server. Check your connection.");
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && data.code === "SESSION") { logout(data.error); throw new Error(data.error || "Session ended."); }
  if (!res.ok) { const err = new Error(data.error || `Request failed (${res.status}).`); err.code = data.code; err.status = res.status; throw err; }
  return data;
}

function confirmDialog({ title, message, ok = "Confirm", danger = false, body = null }) {
  return new Promise((resolve) => {
    const dialog = el("dialog", {}, [
      el("h3", { text: title }),
      el("p", { text: message }),
      body,
      el("div", { class: "row" }, [
        el("span", { class: "spacer" }),
        el("button", { class: "btn", type: "button", text: "Cancel", onClick: () => dialog.close("cancel") }),
        el("button", { class: "btn primary" + (danger ? " danger" : ""), type: "button", text: ok, onClick: () => dialog.close("ok") }),
      ]),
    ]);
    dialog.addEventListener("close", () => { const okay = dialog.returnValue === "ok"; dialog.remove(); resolve(okay ? (dialog.result ?? true) : false); });
    dialog.result = undefined;
    document.body.append(dialog);
    dialog.showModal();
  });
}

// Our own date and time picker (no browser date field). onPick gets an ISO string, or null to clear.
// A date-only calendar for filtering lists.
function pickDay(current, onPick) {
  const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const today = midnight(new Date());
  const selected = current ? midnight(current) : null;
  let shown = new Date((selected || today).getFullYear(), (selected || today).getMonth(), 1);
  const title = el("strong", { "aria-live": "polite" });
  const grid = el("div", { class: "dp-grid" });
  const done = (value) => { dialog.close(); onPick(value); };
  const turn = (by) => { shown = new Date(shown.getFullYear(), shown.getMonth() + by, 1); draw(); };
  function draw() {
    title.textContent = shown.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
    const lead = (shown.getDay() + 6) % 7;
    grid.replaceChildren(
      ...["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => el("span", { text: d })),
      ...Array.from({ length: 42 }, (_, i) => {
        const date = new Date(shown.getFullYear(), shown.getMonth(), i - lead + 1);
        const on = selected?.getTime() === date.getTime();
        return el("button", { type: "button", class: "dp-day" + (date.getMonth() !== shown.getMonth() ? " outside" : "") + (date.getTime() === today.getTime() ? " today" : "") + (on ? " selected" : ""), "aria-pressed": String(on), "aria-label": date.toDateString(), text: String(date.getDate()), onClick: () => done(date) });
      })
    );
  }
  const near = (name, by) => el("button", { class: "btn small", type: "button", text: name, onClick: () => done(new Date(today.getFullYear(), today.getMonth(), today.getDate() + by)) });
  const dialog = el("dialog", { class: "dp", "aria-label": "Choose a date" }, [
    el("div", { class: "dp-head" }, [title, el("span", { class: "spacer" }), el("button", { class: "btn small", type: "button", "aria-label": "Previous month", text: "\u2039", onClick: () => turn(-1) }), el("button", { class: "btn small", type: "button", "aria-label": "Next month", text: "\u203a", onClick: () => turn(1) })]),
    grid,
    el("div", { class: "dp-quick" }, [near("Yesterday", -1), near("Today", 0), near("Tomorrow", 1)]),
    el("div", { class: "row" }, [
      el("button", { class: "btn", type: "button", text: "Any date", onClick: () => done(null) }),
      el("span", { class: "spacer" }),
      el("button", { class: "btn", type: "button", text: "Cancel", onClick: () => dialog.close() }),
    ]),
  ]);
  dialog.addEventListener("close", () => dialog.remove());
  draw();
  document.body.append(dialog);
  dialog.showModal();
}

function pickDateTime(current, onPick) {
  const start = current ? new Date(current) : new Date(Date.now() + 86400000);
  let day = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  let shown = new Date(start.getFullYear(), start.getMonth(), 1);
  const two = (n) => String(n).padStart(2, "0");
  const choose = (name, count, value) => {
    const select = el("select", { "aria-label": name }, Array.from({ length: count }, (_, i) => el("option", { value: two(i), text: two(i) })));
    select.value = two(value);
    return select;
  };
  const hour = choose("Hour", 24, start.getHours()), minute = choose("Minute", 60, start.getMinutes());
  const title = el("strong", { "aria-live": "polite" });
  const grid = el("div", { class: "dp-grid" });
  const turn = (by) => { shown = new Date(shown.getFullYear(), shown.getMonth() + by, 1); draw(); };
  function draw() {
    title.textContent = shown.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
    const lead = (shown.getDay() + 6) % 7;
    grid.replaceChildren(
      ...["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => el("span", { text: d })),
      ...Array.from({ length: 42 }, (_, i) => {
        const date = new Date(shown.getFullYear(), shown.getMonth(), i - lead + 1);
        const on = date.getTime() === day.getTime();
        return el("button", { type: "button", class: "dp-day" + (date.getMonth() !== shown.getMonth() ? " outside" : "") + (on ? " selected" : ""), "aria-pressed": String(on), "aria-label": date.toDateString(), text: String(date.getDate()), onClick: () => { day = date; shown = new Date(date.getFullYear(), date.getMonth(), 1); draw(); } });
      })
    );
  }
  const done = (value) => { dialog.close(); onPick(value); };
  const dialog = el("dialog", { class: "dp", "aria-label": "Choose date and time" }, [
    el("div", { class: "dp-head" }, [title, el("span", { class: "spacer" }), el("button", { class: "btn small", type: "button", "aria-label": "Previous month", text: "\u2039", onClick: () => turn(-1) }), el("button", { class: "btn small", type: "button", "aria-label": "Next month", text: "\u203a", onClick: () => turn(1) })]),
    grid,
    el("div", { class: "dp-time" }, [el("span", { text: "Time" }), hour, el("span", { text: ":" }), minute]),
    el("div", { class: "row" }, [
      el("button", { class: "btn", type: "button", text: "Remove expiry", onClick: () => done(null) }),
      el("span", { class: "spacer" }),
      el("button", { class: "btn", type: "button", text: "Cancel", onClick: () => dialog.close() }),
      el("button", { class: "btn primary", type: "button", text: "Set", onClick: () => done(new Date(day.getFullYear(), day.getMonth(), day.getDate(), Number(hour.value), Number(minute.value)).toISOString()) }),
    ]),
  ]);
  dialog.addEventListener("close", () => dialog.remove());
  draw();
  document.body.append(dialog);
  dialog.showModal();
}

const ago = (iso) => {
  if (!iso) return "never";
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return Math.round(s / 60) + " min ago";
  if (s < 86400) return Math.round(s / 3600) + " h ago";
  if (s < 86400 * 30) return Math.round(s / 86400) + " d ago";
  return new Date(iso).toLocaleDateString();
};
const when = (iso) => (iso ? new Date(iso).toLocaleString() : "");
// Date cells carry the real time, so sorting a column doesn't compare words like "3 d ago".
const stamp = (iso) => String(iso ? new Date(iso).getTime() : 0);
const clone = (v) => JSON.parse(JSON.stringify(v));

// ---------------------------------------------------------------- state
let overviewCache = null;
let view = "overview";
// [section, [[id, label, icon, shortcut key]]]. "G" then the key jumps to a section.
const NAV = [
  ["Monitor", [["overview", "Overview", "home", "o"], ["insights", "Insights", "chart", "i"], ["usage", "APIs", "pulse", "a"], ["errors", "Errors", "alert", "e"]]],
  ["Audience", [["messages", "Messages", "mail", "m"], ["users", "Users", "users", "u"]]],
  ["Product", [["predictions", "Predictions", "target", "p"], ["config", "Remote config", "sliders", "c"], ["placements", "Placements", "layout", "l"], ["seo", "SEO", "search", "s"]]],
  ["Security", [["security", "Security", "shield", "y"], ["audit", "Audit log", "list", "d"]]],
];
const ALL_NAV = NAV.flatMap(([, items]) => items);
const groupOf = (id) => NAV.find(([, items]) => items.some(([i]) => i === id))?.[0] || "";
const TAB_IDS = ["overview", "messages", "users", "predictions"];
const VIEWS = NAV.flatMap(([, items]) => items.map(([id, label]) => [id, label]));

// notice: why the person was signed out (shown on the sign-in screen). Passing nothing is a deliberate
// sign-out, which also ends the session on the server so the token is dead everywhere.
function logout(notice) {
  const deliberate = typeof notice !== "string";
  if (deliberate && session.token) api("logout").catch(() => {});
  document.querySelectorAll("dialog").forEach((d) => d.close()); // nothing from the session stays over the sign-in screen
  clearTimers(); // otherwise the session clock fires again and shows a false "session expired" notice
  session.clear();
  overviewCache = null;
  renderLogin(deliberate ? "You signed out of the admin panel." : notice);
}

// ---------------------------------------------------------------- login
function renderLogin(notice = "", notConfigured = false) {
  const error = el("div", { class: "error", role: "alert", hidden: true });
  const show = (m) => { error.textContent = m; error.hidden = !m; };
  if (notice) show(notice);
  const button = el("button", { class: "btn primary", type: "button", text: "Open admin panel" });
  // Trying to sign in by itself: keep the loading screen, and only draw the card if that doesn't work.
  let wrap = null;
  const reveal = () => { if (!wrap.isConnected) $app.replaceChildren(wrap); };
  const enter = async () => {
    show(""); button.disabled = true;
    try {
      const accessToken = await getAccessToken();
      if (!accessToken) { show("Sign in to Scoutwave with your admin email, then come back here."); reveal(); return; }
      const data = await api("login", { accessToken });
      session.set(data.token, data.expiresAt);
      session.degraded = !!data.degraded;
      location.hash = "#/overview";
      renderShell();
    } catch (err) {
      show(err.message);
      reveal();
    } finally {
      button.disabled = false;
    }
  };
  button.addEventListener("click", enter);
  wrap = el("div", { class: "login-wrap" }, [el("div", { class: "login-card" }, [
    el("div", { class: "brand" }, [el("span", { class: "brand-dot" }), "Scoutwave control room"]),
    el("h1", { text: "Admin" }),
    el("p", { text: notConfigured ? "The server needs one setting before anyone can sign in." : "Use your Scoutwave account." }),
    error, button,
    el("a", { class: "btn", href: "/auth/login", text: "Sign in to Scoutwave" }),
  ])]);
  if (notConfigured || notice) return reveal();
  $app.replaceChildren(el("p", { class: "boot", text: "Signing you in\u2026" }));
  enter();
}

// ---------------------------------------------------------------- shell
let sessionTimer = null, statusTimer = null;
function clearTimers() { clearInterval(sessionTimer); clearInterval(statusTimer); sessionTimer = statusTimer = null; }
const $ = (sel) => document.querySelector(sel);
const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform || "");

// A small segmented control that remembers its choice (theme, density).
function segmented(label, key, options, fallback) {
  const group = el("div", { class: "seg", role: "group", "aria-label": label });
  const paint = () => group.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.value === prefs.get(key, fallback))));
  for (const [value, text] of options) group.append(el("button", { type: "button", "data-value": value, text, onClick: () => { prefs.set(key, value); applyAppearance(); paint(); } }));
  paint();
  return group;
}
const appearanceControls = () => el("div", { class: "appearance" }, [
  el("div", { class: "appearance-row" }, [el("span", { text: "Theme" }), segmented("Theme", "theme", [["auto", "Auto"], ["light", "Light"], ["dark", "Dark"]], "auto")]),
  el("div", { class: "appearance-row" }, [el("span", { text: "Density" }), segmented("Density", "density", [["comfortable", "Relaxed"], ["compact", "Compact"]], "comfortable")]),
]);

function toggleRail() {
  prefs.set("rail", prefs.get("rail", "0") === "1" ? "0" : "1");
  applyAppearance();
  const on = prefs.get("rail", "0") === "1";
  $(".rail-btn")?.setAttribute("aria-label", on ? "Expand sidebar" : "Collapse sidebar");
}

function renderShell() {
  clearTimers();
  let closed;
  try { closed = new Set(JSON.parse(prefs.get("closed", "[]"))); } catch { closed = new Set(); }
  const navItem = ([id, label, ic]) => el("button", { class: "nav-btn", type: "button", "data-view": id, title: label, "aria-current": id === view ? "page" : null, onClick: () => { location.hash = "#/" + id; } }, [icon(ic), el("span", { class: "nav-label", text: label }), id === "messages" ? el("span", { class: "count", id: "msg-count", hidden: true }) : null]);
  const groups = NAV.map(([group, items]) => {
    const open = !closed.has(group) || items.some(([id]) => id === view);
    const body = el("div", { class: "nav-items", id: "grp-" + group.toLowerCase(), hidden: !open }, items.map(navItem));
    const head = el("button", { class: "nav-group", type: "button", "aria-expanded": String(open), "aria-controls": body.id }, [el("span", { text: group }), icon("chevdown")]);
    head.addEventListener("click", () => {
      const opening = body.hidden;
      body.hidden = !opening; head.setAttribute("aria-expanded", String(opening));
      if (opening) closed.delete(group); else closed.add(group);
      prefs.set("closed", JSON.stringify([...closed]));
    });
    return el("div", { class: "nav-section" }, [head, body]);
  });
  const railOn = prefs.get("rail", "0") === "1";
  const side = el("nav", { class: "side", "aria-label": "Sections" }, [
    el("div", { class: "side-top" }, [
      el("div", { class: "brand" }, [el("span", { class: "brand-dot" }), el("span", { class: "brand-name", text: "Control room" })]),
      el("button", { class: "icon-btn rail-btn", type: "button", "aria-label": railOn ? "Expand sidebar" : "Collapse sidebar", title: "Collapse or expand the sidebar ( [ )", onClick: toggleRail }, [icon("panel")]),
    ]),
    el("button", { class: "search-btn", type: "button", "aria-label": "Search and jump", title: "Search and jump", onClick: () => openPalette() }, [icon("search"), el("span", { class: "search-text", text: "Search or jump to…" }), el("kbd", { text: isMac() ? "⌘K" : "Ctrl K" })]),
    el("div", { class: "nav-scroll" }, groups),
    el("div", { class: "side-foot" }, [
      appearanceControls(),
      el("span", { id: "session-left" }),
      el("button", { class: "btn small", type: "button", title: "Sign out", "aria-label": "Sign out", onClick: () => logout() }, [icon("logout"), el("span", { class: "nav-label", text: "Sign out" })]),
    ]),
  ]);

  const topbar = el("header", { class: "topbar" }, [
    el("div", { class: "crumb" }, [el("span", { class: "crumb-root", text: "Control room" }), icon("chevron"), el("span", { class: "crumb-group", id: "crumb-group" }), icon("chevron"), el("strong", { id: "crumb-page" })]),
    el("span", { class: "spacer" }),
    el("div", { class: "status-chips", id: "status-chips", "aria-label": "Live status" }),
    el("button", { class: "icon-btn", type: "button", "aria-label": "Search and jump", title: "Search (" + (isMac() ? "⌘K" : "Ctrl K") + ")", onClick: () => openPalette() }, [icon("search")]),
    el("button", { class: "icon-btn", type: "button", "aria-label": "Keyboard shortcuts", title: "Keyboard shortcuts ( ? )", onClick: () => openShortcuts() }, [icon("keyboard")]),
    el("button", { class: "icon-btn", type: "button", "aria-label": "Refresh this section", title: "Refresh this section", onClick: () => route() }, [icon("refresh")]),
  ]);
  const main = el("main", { class: "main", id: "main", tabindex: "-1" });
  const tabbar = el("nav", { class: "tabbar", "aria-label": "Main sections" }, [
    ...TAB_IDS.map((id) => { const [, label, ic] = ALL_NAV.find(([i]) => i === id); return el("button", { class: "tab-btn", type: "button", "data-view": id, "aria-current": id === view ? "page" : null, onClick: () => { location.hash = "#/" + id; } }, [icon(ic), el("span", { text: label })]); }),
    el("button", { class: "tab-btn", type: "button", id: "tab-more", onClick: () => openMore() }, [icon("more"), el("span", { text: "More" })]),
  ]);
  $app.replaceChildren(el("div", { class: "shell" + (railOn ? " rail" : "") }, [side, el("div", { class: "stage" }, [topbar, main]), tabbar]));

  const tick = () => {
    const left = session.expires - Date.now();
    if (left <= 0) { logout("Your session has expired. Sign in again."); return; }
    const t = $("#session-left"); if (t) t.textContent = "Session ends in " + (left > 3600e3 ? Math.floor(left / 3600e3) + " h " + Math.floor((left % 3600e3) / 60e3) + " m" : Math.max(1, Math.round(left / 60e3)) + " m");
  };
  tick(); sessionTimer = setInterval(tick, 30000);
  statusTimer = setInterval(refreshStatus, 120000);

  // Any table that shows up in a section can be sorted by clicking its column headers.
  let pending = 0;
  new MutationObserver(() => { clearTimeout(pending); pending = setTimeout(() => sortableTables(main), 60); }).observe(main, { childList: true, subtree: true });
  route();
  if (view !== "overview") refreshStatus(); // the overview loads the same figures itself
}

// ---- the live status strip in the top bar
function statusChip(ic, text, tone, to, title) {
  return el("button", { class: "status-chip " + tone, type: "button", title, onClick: () => { location.hash = "#/" + to; } }, [icon(ic), el("span", { text })]);
}
function applyStatus(data) {
  const box = $("#status-chips");
  if (!box || !data) return;
  const f = data.football || {};
  const pct = f.ok && f.limit ? Math.round((f.used / f.limit) * 100) : null;
  const errors = new Set((data.recentErrors || []).map((e) => e.source + e.kind + e.endpoint)).size;
  const chips = [];
  if (pct != null) chips.push(statusChip("pulse", `Football data ${pct}%`, pct >= 85 ? "bad" : pct >= 70 ? "warn" : "ok", "usage", "Football data requests used today"));
  chips.push(errors ? statusChip("alert", `${errors} error${errors === 1 ? "" : "s"}`, "bad", "errors", "Recent service errors") : statusChip("shield", "No errors", "ok", "errors", "Recent service errors"));
  if (data.config?.maintenance?.on) chips.push(statusChip("sliders", "Maintenance on", "bad", "config", "Users see the maintenance screen"));
  box.replaceChildren(...chips);
  updateInboxCount(data.inbox?.new);
}
// The background refresh counts as use on the server, so it only runs while someone is actually here.
let lastActive = Date.now();
for (const type of ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"]) document.addEventListener(type, () => { lastActive = Date.now(); }, { passive: true });
async function refreshStatus() {
  if (document.hidden || !session.token || Date.now() - lastActive > 120000) return;
  try { const data = await api("overview"); overviewCache = data; applyStatus(data); } catch { /* a failed background check stays quiet */ }
}

// ---- tables: click a column header to sort (numbers, percentages and text)
// Wide tables become one card per row on phones; each cell needs its column's name for that.
function stackTable(table) {
  const names = [...table.tHead.rows[0].cells].map((th) => th.textContent);
  for (const row of table.tBodies[0].rows) if (!row.classList.contains("day-row")) [...row.cells].forEach((td, i) => td.setAttribute("data-label", names[i]));
  table.classList.add("stacked");
  return table;
}

function sortableTables(root) {
  const value = (cell) => {
    const raw = (cell?.dataset?.sort ?? cell?.textContent ?? "").trim();
    const n = Number(raw.replace(/[%,\s]/g, ""));
    return raw !== "" && Number.isFinite(n) ? n : raw.toLowerCase();
  };
  for (const table of root.querySelectorAll("table:not([data-sortable])")) {
    table.dataset.sortable = "1";
    const head = table.tHead?.rows[0], body = table.tBodies[0];
    if (!head || !body || body.querySelector("td[colspan]")) continue;
    [...head.cells].forEach((th, col) => {
      if (!th.textContent.trim()) return;
      th.classList.add("sortable"); th.tabIndex = 0; th.setAttribute("aria-sort", "none");
      const sort = () => {
        const dir = th.getAttribute("aria-sort") === "ascending" ? "descending" : "ascending";
        for (const other of head.cells) if (other.classList.contains("sortable")) other.setAttribute("aria-sort", "none");
        th.setAttribute("aria-sort", dir);
        const rows = [...body.rows].map((row, i) => ({ row, i, v: value(row.cells[col]) }));
        rows.sort((x, y) => {
          const bothNum = typeof x.v === "number" && typeof y.v === "number";
          const c = bothNum ? x.v - y.v : String(x.v).localeCompare(String(y.v), undefined, { numeric: true });
          return (dir === "ascending" ? c : -c) || x.i - y.i;
        });
        body.append(...rows.map((r) => r.row));
      };
      th.addEventListener("click", sort);
      th.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); sort(); } });
    });
  }
}

function route() {
  const wanted = (location.hash.replace(/^#\//, "") || "overview").split("?")[0];
  view = VIEWS.some(([id]) => id === wanted) ? wanted : "overview";
  document.querySelectorAll("[data-view]").forEach((b) => b.setAttribute("aria-current", b.dataset.view === view ? "page" : "false"));
  $("#tab-more")?.setAttribute("aria-current", TAB_IDS.includes(view) ? "false" : "page");
  const label = VIEWS.find(([id]) => id === view)?.[1] || "";
  const g = $("#crumb-group"), pg = $("#crumb-page");
  if (g) g.textContent = groupOf(view);
  if (pg) pg.textContent = label;
  document.title = label + " - Scoutwave control room";
  const main = $("#main");
  if (!main) return;
  // Each visit draws into its own box, so a slow section can't paint over the one opened after it.
  const page = el("div", { class: "page" }, [skeleton()]);
  main.replaceChildren(page);
  window.scrollTo(0, 0);
  const render = { overview: viewOverview, insights: viewInsights, config: viewConfig, messages: viewMessages, users: viewUsers, usage: viewUsage, errors: viewErrors, placements: viewPlacements, seo: viewSeo, security: viewSecurity, predictions: viewPredictions, audit: viewAudit }[view];
  render(page).catch((err) => page.replaceChildren(el("div", { class: "error", role: "alert", text: err.message || "Could not load this section." })));
  main.focus({ preventScroll: true });
}

function header(title, subtitle, actions) {
  return [el("div", { class: "page-head" }, [el("div", { class: "page-title" }, [el("h1", { text: title }), el("p", { class: "sub", text: subtitle })]), actions && actions.length ? el("div", { class: "page-actions" }, actions) : null])];
}
const refreshButton = () => el("button", { class: "btn small", type: "button", onClick: () => route() }, [icon("refresh"), "Refresh"]);

function updateInboxCount(n) {
  const badge = $("#msg-count");
  if (!badge) return;
  badge.hidden = !n;
  badge.textContent = String(n || "");
}

// ---------------------------------------------------------------- overview
async function viewOverview(main) {
  const [data, ins] = await Promise.all([api("overview"), api("insights").catch(() => null)]);
  overviewCache = data;
  updateInboxCount(data.inbox?.new);
  const f = data.football || {};
  const pct = f.ok && f.limit ? Math.min(100, Math.round((f.used / f.limit) * 100)) : null;
  const cfg = data.config || {};
  applyStatus(data);
  // The usage bar, with a marker where the background jobs stop so the app always keeps its share of the day.
  const keepPct = Math.round((f.keepFreeShare ?? 0.3) * 100);
  const bar = el("div", { class: "bar quota-bar" + (pct >= 85 ? " hot" : ""), role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": pct ?? 0, "aria-label": "Football data requests used today" }, [el("span"), f.ok ? el("i", { class: "marker", title: `Background jobs stop at ${100 - keepPct}%` }) : null]);
  bar.firstChild.style.width = (pct ?? 0) + "%";
  if (bar.lastChild !== bar.firstChild) bar.lastChild.style.left = (100 - keepPct) + "%";
  const u = ins?.users, m = ins?.messages, pr = ins?.predictions;
  const left = data.footballLeft || { total: null, counted: 0, sources: [] };
  const leftText = left.total == null ? "–" : left.total.toLocaleString();
  const fromText = left.counted ? `requests left across ${left.counted} football API${left.counted === 1 ? "" : "s"}` : "No football API has reported what it has left";

  // What needs a person's attention right now.
  const todo = [];
  for (const h of data.health || []) if (!h.ok) todo.push({ tone: "bad", title: h.label, detail: h.detail });
  // Why a service is failing, in the provider's own words (users only ever see "try again").
  const seen = new Set();
  for (const e of data.recentErrors || []) {
    const key = e.source + e.kind + e.endpoint;
    if (seen.has(key) || seen.size >= 4) continue;
    seen.add(key);
    todo.push({ tone: ["banned", "key", "config", "quota"].includes(e.kind) ? "bad" : "warn", title: `${SERVICE_NAMES[e.source] || e.source}: ${e.label}`, detail: `${e.reason}. Happened ${e.count} time${e.count === 1 ? "" : "s"}, last ${when(e.last_at)}.`, to: "errors" });
  }
  if (data.inbox?.new > 0) todo.push({ tone: "warn", title: `${data.inbox.new} new message${data.inbox.new === 1 ? "" : "s"} waiting`, detail: "Feedback and issue reports from the app.", to: "messages" });
  if (cfg.maintenance?.on) todo.push({ tone: "bad", title: "Maintenance mode is on", detail: "Users see the maintenance screen.", to: "config" });
  if (pct != null && pct >= 85) todo.push({ tone: "warn", title: `Football API quota is ${pct}% used`, detail: "Prediction runs keep working but cover fewer matches.", to: "usage" });
  const attention = el("div", { class: "card" }, [
    el("div", { class: "card-head" }, [el("h2", { text: "Needs attention" }), el("span", { class: "chip " + (todo.length ? "warn" : "ok"), text: todo.length ? String(todo.length) : "All clear" })]),
    todo.length
      ? el("div", { class: "todo" }, todo.map((t) => el(t.to ? "button" : "div", { class: "todo-row", ...(t.to ? { type: "button", onClick: () => { location.hash = "#/" + t.to; } } : {}) }, [el("span", { class: "dot " + (t.tone === "bad" ? "" : "warn"), "aria-hidden": "true" }), el("div", {}, [el("strong", { text: t.title }), el("small", { text: t.detail })]), t.to ? icon("chevron") : null])))
      : el("p", { class: "sub", text: "Every check passes and nothing is waiting for you." }),
  ]);

  const tools = el("div", { class: "card" }, [
    el("h2", { text: "Quick tools" }),
    el("div", { class: "tools" }, [
      tool("mail", "Mark all messages read", "Clears the new-message badge. Nothing is deleted.", async () => {
        try { const r = await api("messages_mark_read"); toast(`${r.updated} message${r.updated === 1 ? "" : "s"} marked read`); route(); } catch (e) { toast(e.message, true); }
      }),
      tool("refresh", "Clear old saved football data", "Drops saved tables and results older than 6 hours.", async () => {
        if (!(await confirmDialog({ title: "Clear old saved football data?", message: "The next prediction run fetches fresh copies. It may use more football API requests.", ok: "Clear" }))) return;
        try { const r = await api("cache_purge", { scope: "old" }); toast(`${r.removed} saved item${r.removed === 1 ? "" : "s"} cleared`); } catch (e) { toast(e.message, true); }
      }),
      tool("target", "Open predictions", "Run the prediction job now and check accuracy.", () => { location.hash = "#/predictions"; }),
    ]),
  ]);

  main.replaceChildren(
    ...header("Overview", "Health, audience and what needs you.", []),
    el("div", { class: "stack" }, [
      el("div", { class: "banner " + (todo.some((t) => t.tone === "bad") ? "bad" : todo.length ? "warn" : "ok") }, [
        el("span", { class: "banner-ico" }, [icon(todo.length ? "alert" : "shield")]),
        el("div", { class: "banner-text" }, [el("strong", { text: todo.length ? `${todo.length} thing${todo.length === 1 ? "" : "s"} need${todo.length === 1 ? "s" : ""} attention` : "Everything is running normally" }), el("small", { text: todo.length ? "Details are listed below." : "Every check passes and nothing is waiting for you." })]),
        el("div", { class: "banner-meta" }, [el("span", { text: "Version " + data.version }), el("span", { text: data.deploy.env }), data.deploy.commit ? el("code", { text: data.deploy.commit }) : null, el("span", { text: "Updated " + new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) })]),
      ]),
      el("div", { class: "grid" }, [
        kpi("Registered users", data.users == null ? "–" : data.users.toLocaleString(), u ? `+${u.new7} this week, ${u.active7} active in 7 days` : "", u?.signups.slice(-14).map((d) => d.signups)),
        kpi("New messages", data.inbox?.new == null ? "–" : String(data.inbox.new), data.inbox?.total != null ? `${data.inbox.total} in total` : "", m?.perDay.slice(-14).map((d) => d.messages)),
        kpi("Football requests left", leftText, fromText),
        kpi("Predictions, next 7 days", pr ? String(pr.upcomingTotal) : "–", pr ? "matches with a prediction" : "", pr?.upcoming.map((d) => d.predictions)),
      ]),
      el("div", { class: "split" }, [attention, el("div", { class: "card quota" }, [
        el("div", { class: "card-head" }, [el("h2", { text: "Football data quota" }), f.ok && f.plan ? el("span", { class: "chip", text: f.plan }) : null]),
        el("div", { class: "num", text: leftText }),
        el("div", { class: "kpi-sub", text: fromText }),
        ...left.sources.map((x) => el("p", { class: "hint", text: `${x.name}: ${x.note || `${x.remaining.toLocaleString()} left (reported ${when(x.at)})`}` })),
        el("div", { class: "kpi-sub", text: f.ok ? `API-Football: ${f.used} of ${f.limit} requests used today` : "API-Football's quota could not be read right now." }),
        f.ok ? bar : null,
        f.ok ? el("p", { class: "hint", text: `Prediction and grading jobs stop at ${100 - keepPct}%, so ${keepPct}% of the day stays free for the app. Top leagues are predicted first.` }) : null,
        el("div", { class: "row" }, [el("button", { class: "btn small", type: "button", text: "See usage", onClick: () => { location.hash = "#/usage"; } })]),
      ])]),
      el("div", { class: "grid wide" }, [
        el("div", { class: "card" }, [el("h2", { text: "Health checks" }), el("div", { class: "health" }, data.health.map((h) =>
          el("div", { class: "health-row" }, [el("span", { class: "dot" + (h.ok ? " ok" : ""), role: "img", "aria-label": h.ok ? "OK" : "Needs attention" }), el("div", {}, [el("strong", { text: h.label }), el("small", { text: h.detail })])])))]),
        el("div", { class: "card" }, [el("h2", { text: "Live right now" }), el("div", { class: "health" }, [
          liveRow("Maintenance mode", cfg.maintenance?.on ? "bad" : "ok", cfg.maintenance?.on ? "ON: users see the maintenance screen" : "Off"),
          liveRow("Announcement banner", cfg.announcement?.on ? "warn" : "ok", cfg.announcement?.on ? `Showing: “${cfg.announcement.text}”` : "None"),
          liveRow("Minimum app version", "ok", cfg.minVersion || "0.0.0"),
          liveRow("Predictions", cfg.flags?.predictions ? "ok" : "warn", cfg.flags?.predictions ? "Enabled for everyone" : "Off (coming soon)"),
          liveRow("Advanced themes", cfg.flags?.advancedThemes === false ? "bad" : "ok", cfg.flags?.advancedThemes === false ? "Disabled (kill switch)" : "Enabled"),
        ]), el("div", { class: "row" }, [el("button", { class: "btn small", type: "button", text: "Edit remote config", onClick: () => { location.hash = "#/config"; } })])]),
      ]),
      tools,
    ])
  );
}

function tool(ic, title, detail, run) {
  return el("button", { class: "tool", type: "button", onClick: run }, [el("span", { class: "tool-ico" }, [icon(ic)]), el("span", { class: "tool-text" }, [el("strong", { text: title }), el("small", { text: detail })])]);
}

function liveRow(label, tone, detail) {
  return el("div", { class: "health-row" }, [el("span", { class: "dot" + (tone === "ok" ? " ok" : tone === "warn" ? " warn" : ""), "aria-hidden": "true" }), el("div", {}, [el("strong", { text: label }), el("small", { text: detail })])]);
}

// ---------------------------------------------------------------- config
const FLAG_INFO = {
  ads: ["Ads", "Adsterra display ads in the app. Turn off to hide every ad at once. Premium members never see them."],
  predictions: ["Predictions", "Show Scoutwave's own prediction model on match pages and the VIP tab."],
  advancedThemes: ["Advanced themes", "Kill switch for Fire, Water, Ice and Bubbles. Turn off if they ever misbehave."],
  serverEntitlements: ["Account Premium and coins", "Signed-in users get Premium, coins and unlocks from their account (granted here, spent through the server). Guests keep the local demo. Needs migration 002."],
};

const PLACEMENT_SLOTS = [
  ["news_list", "In the news list", "After the fourth story in the list."],
  ["news_top", "Top of a story", "Under the headline, above the summary."],
  ["news_inline", "Middle of a story", "After the summary, above the full-story button."],
  ["news_bottom", "End of a story", "Under the full-story button."],
];

const SOURCES = [
  ["apifootball", "API-Football", "Everything: scores, standings, lineups, stats and predictions. Off stops all of its calls."],
  ["goal", "GOAL API", "Day and live match lists only."],
  ["kickoff", "KickoffAPI", "Day and live match lists only."],
  ["highlightly", "Highlightly", "Day and live match lists, plus video highlight links."],
];

async function viewConfig(main) {
  const { config, flagsKnown } = await api("config_get");
  const loaded = clone(config);
  let draft = clone(config);
  const a = () => draft.announcement;

  const summary = () => {
    const out = [];
    for (const k of flagsKnown) if (loaded.flags[k] !== draft.flags[k]) out.push(`${(FLAG_INFO[k] || [k])[0]}: ${draft.flags[k] ? "on" : "off"}`);
    for (const [id, name] of SOURCES) if (loaded.providers[id] !== draft.providers[id]) out.push(`${name}: ${draft.providers[id] ? "on" : "off"}`);
    if (loaded.providers.primary !== draft.providers.primary) out.push(`Primary football source: ${draft.providers.primary}`);
    if (SOURCES.every(([id]) => !draft.providers[id])) out.push("Warning: ALL football data sources are off");
    if (JSON.stringify(loaded.maintenance) !== JSON.stringify(draft.maintenance)) out.push(`Maintenance mode: ${draft.maintenance.on ? "ON" : "off"}`);
    if (JSON.stringify(loaded.announcement) !== JSON.stringify(draft.announcement)) out.push(`Announcement: ${draft.announcement.on ? "showing" : "off"}`);
    if (JSON.stringify(loaded.placements) !== JSON.stringify(draft.placements)) out.push("News placements changed");
    if (loaded.minVersion !== draft.minVersion) out.push(`Minimum version: ${draft.minVersion}`);
    if (JSON.stringify(loaded.fxPrices) !== JSON.stringify(draft.fxPrices)) out.push("Theme prices changed");
    if (loaded.tipCost !== draft.tipCost) out.push(`Tip unlock cost: ${draft.tipCost} coins`);
    return out;
  };

  const save = el("button", { class: "btn primary", type: "button", text: "Save changes" });
  const revert = el("button", { class: "btn", type: "button", text: "Discard changes" });
  const status = el("span", { class: "sub" });
  const refreshBar = () => { const n = summary().length; save.disabled = !n; revert.disabled = !n; status.textContent = n ? `${n} unsaved change${n > 1 ? "s" : ""}` : "Everything is saved"; };

  const toggle = (get, set, label) => {
    const t = el("button", { class: "toggle", type: "button", role: "switch", "aria-checked": String(!!get()), "aria-label": label });
    t.addEventListener("click", () => { set(!get()); t.setAttribute("aria-checked", String(!!get())); refreshBar(); paintPreview(); });
    return t;
  };
  const input = (props, get, set) => {
    const i = el("input", { ...props, value: get() ?? "" });
    i.addEventListener("input", () => { set(i.value); refreshBar(); paintPreview(); });
    return i;
  };

  const primarySel = el("select", { id: "src-primary" }, [["auto", "Automatic (API-Football first)"], ...SOURCES].map(([v, name]) => el("option", { value: v, text: name })));
  primarySel.value = draft.providers.primary; primarySel.addEventListener("change", () => { draft.providers.primary = primarySel.value; refreshBar(); });

  const preview = el("div", { class: "preview info" });
  const paintPreview = () => { preview.className = "preview " + a().level; preview.textContent = a().text || "Your announcement text appears here."; };

  const levelSel = el("select", { id: "an-level" }, ["info", "warn", "success"].map((l) => el("option", { value: l, text: l === "info" ? "Information" : l === "warn" ? "Warning" : "Good news" })));
  levelSel.value = a().level; levelSel.addEventListener("change", () => { a().level = levelSel.value; refreshBar(); paintPreview(); });
  const expiryText = () => (a().expiresAt ? new Date(a().expiresAt).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "No expiry. Tap to set one");
  const expiry = el("button", { id: "an-exp", class: "btn", type: "button", "aria-haspopup": "dialog", text: expiryText() });
  expiry.addEventListener("click", () => pickDateTime(a().expiresAt, (iso) => { a().expiresAt = iso; expiry.textContent = expiryText(); refreshBar(); }));

  main.replaceChildren(
    ...header("Remote config", "Changes reach every device within about a minute. No deploy needed."),
    el("div", { class: "stack" }, [
      el("div", { class: "card" }, [
        el("h2", { text: "Football data sources" }),
        el("p", { class: "sub", text: "Switch each provider on or off. A provider also has to be set up on the server. Cached answers can take a few minutes to change over." }),
        ...SOURCES.map(([id, name, hint]) => el("div", { class: "switch" }, [el("div", {}, [el("div", { class: "t", text: name }), el("div", { class: "d", text: hint })]), toggle(() => draft.providers[id], (v) => { draft.providers[id] = v; }, name)])),
        el("div", { class: "field" }, [el("label", { for: "src-primary", text: "Primary (the others are backups)" }), primarySel]),
      ]),
      el("div", { class: "card" }, [el("h2", { text: "Feature flags" }), ...flagsKnown.map((k) => el("div", { class: "switch" }, [el("div", {}, [el("div", { class: "t", text: (FLAG_INFO[k] || [k])[0] }), el("div", { class: "d", text: (FLAG_INFO[k] || ["", ""])[1] })]), toggle(() => draft.flags[k], (v) => { draft.flags[k] = v; }, (FLAG_INFO[k] || [k])[0])]))]),
      el("div", { class: "card" }, [
        el("h2", { text: "Maintenance mode" }),
        el("div", { class: "switch" }, [el("div", {}, [el("div", { class: "t", text: "Show the maintenance screen to everyone" }), el("div", { class: "d", text: "The app is replaced by a friendly message until you turn this off. This dashboard keeps working." })]), toggle(() => draft.maintenance.on, (v) => { draft.maintenance.on = v; }, "Maintenance mode")]),
        el("div", { class: "field" }, [el("label", { for: "mt-msg", text: "Message (optional)" }), input({ id: "mt-msg", type: "text", maxlength: "300", placeholder: "We're upgrading live scores and will be back shortly." }, () => draft.maintenance.message, (v) => { draft.maintenance.message = v; })]),
      ]),
      el("div", { class: "card" }, [
        el("h2", { text: "Announcement banner" }),
        el("div", { class: "switch" }, [el("div", {}, [el("div", { class: "t", text: "Show a banner at the top of the app" }), el("div", { class: "d", text: "People can dismiss it. Editing the text shows it again to everyone." })]), toggle(() => a().on, (v) => { a().on = v; }, "Announcement banner")]),
        el("div", { class: "field" }, [el("label", { for: "an-text", text: "Text" }), input({ id: "an-text", type: "text", maxlength: "240", placeholder: "Predictions are live. Try them on any match page." }, () => a().text, (v) => { a().text = v; })]),
        el("div", { class: "two" }, [
          el("div", { class: "field" }, [el("label", { for: "an-level", text: "Style" }), levelSel]),
          el("div", { class: "field" }, [el("label", { for: "an-link", text: "Link (optional)" }), input({ id: "an-link", type: "text", maxlength: "300", placeholder: "https://… or /news" }, () => a().link, (v) => { a().link = v; })]),
        ]),
        el("div", { class: "field" }, [el("label", { for: "an-exp", text: "Hide automatically after (optional)" }), expiry]),
        el("div", { class: "field" }, [el("label", { text: "Preview" }), preview]),
      ]),
      el("div", { class: "card" }, [
        el("h2", { text: "News placements" }),
        el("p", { class: "sub", text: "Spaces for an ad or a promotion in the news section. Each is labelled so it can't be mistaken for a story, and stays hidden until it has a headline and a link and is switched on." }),
        ...PLACEMENT_SLOTS.map(([slot, title, hint]) => {
          const p = () => draft.placements[slot];
          const labelSel = el("select", { id: "pl-label-" + slot }, ["Sponsored", "Ad", "Partner", "Promoted"].map((l) => el("option", { value: l, text: l })));
          labelSel.value = p().label; labelSel.addEventListener("change", () => { p().label = labelSel.value; refreshBar(); });
          return el("div", { class: "placement-editor" }, [
            el("div", { class: "switch" }, [el("div", {}, [el("div", { class: "t", text: title }), el("div", { class: "d", text: hint })]), toggle(() => p().on, (v) => { p().on = v; }, title)]),
            el("div", { class: "two" }, [
              el("div", { class: "field" }, [el("label", { for: "pl-title-" + slot, text: "Headline" }), input({ id: "pl-title-" + slot, type: "text", maxlength: "90", placeholder: "Short and clear" }, () => p().title, (v) => { p().title = v; })]),
              el("div", { class: "field" }, [el("label", { for: "pl-label-" + slot, text: "Label shown" }), labelSel]),
            ]),
            el("div", { class: "field" }, [el("label", { for: "pl-text-" + slot, text: "Text (optional)" }), input({ id: "pl-text-" + slot, type: "text", maxlength: "200" }, () => p().text, (v) => { p().text = v; })]),
            el("div", { class: "two" }, [
              el("div", { class: "field" }, [el("label", { for: "pl-link-" + slot, text: "Link" }), input({ id: "pl-link-" + slot, type: "text", maxlength: "500", placeholder: "https://… or /premium" }, () => p().link, (v) => { p().link = v; })]),
              el("div", { class: "field" }, [el("label", { for: "pl-cta-" + slot, text: "Button text" }), input({ id: "pl-cta-" + slot, type: "text", maxlength: "24", placeholder: "Learn more" }, () => p().cta, (v) => { p().cta = v; })]),
            ]),
            el("div", { class: "two" }, [
              el("div", { class: "field" }, [el("label", { for: "pl-start-" + slot, text: "Starts (optional)" }), input({ id: "pl-start-" + slot, type: "date" }, () => p().startsAt || "", (v) => { p().startsAt = v; })]),
              el("div", { class: "field" }, [el("label", { for: "pl-end-" + slot, text: "Ends (optional, last day shown)" }), input({ id: "pl-end-" + slot, type: "date" }, () => p().endsAt || "", (v) => { p().endsAt = v; })]),
            ]),
            el("div", { class: "field" }, [el("label", { for: "pl-img-" + slot, text: "Image address (optional, https)" }), input({ id: "pl-img-" + slot, type: "text", maxlength: "500", placeholder: "https://…/banner.jpg" }, () => p().image, (v) => { p().image = v; })]),
          ]);
        }),
      ]),
      el("div", { class: "card" }, [
        el("h2", { text: "Minimum app version" }),
        el("p", { class: "sub", text: "Devices older than this are asked to update before they can continue. Leave at 0.0.0 for no limit." }),
        el("div", { class: "field" }, [el("label", { for: "min-v", text: "Version" }), input({ id: "min-v", type: "text", maxlength: "20", placeholder: "0.0.0" }, () => draft.minVersion, (v) => { draft.minVersion = v; })]),
      ]),
      el("div", { class: "card" }, [
        el("h2", { text: "Coin prices" }),
        el("div", { class: "field" }, [el("label", { for: "tip-cost", text: "Unlock one tip (coins)" }), input({ id: "tip-cost", type: "number", min: "0", max: "500", step: "1" }, () => draft.tipCost, (v) => { draft.tipCost = v === "" ? "" : Number(v); })]),
        el("h2", { text: "Theme prices (coins)" }),
        el("div", { class: "grid" }, ["fire", "ice", "bubbles"].map((k) => el("div", { class: "field" }, [el("label", { for: "px-" + k, text: k[0].toUpperCase() + k.slice(1) }), input({ id: "px-" + k, type: "number", min: "0", max: "5000", step: "1" }, () => draft.fxPrices[k], (v) => { draft.fxPrices[k] = v === "" ? "" : Number(v); })]))),
        el("p", { class: "sub", text: "Water is part of Pro and Pro Plus and cannot be bought with coins." }),
      ]),
      el("div", { class: "savebar" }, [save, revert, status]),
    ])
  );
  paintPreview(); refreshBar();

  revert.addEventListener("click", () => viewConfig(main));
  save.addEventListener("click", async () => {
    const lines = summary();
    const ok = await confirmDialog({ title: "Publish these changes?", message: lines.join("\n") + "\n\nThey go live for every user.", ok: "Publish", danger: draft.maintenance.on && !loaded.maintenance.on });
    if (!ok) return;
    save.disabled = true; save.textContent = "Saving…";
    try {
      await api("config_set", { config: draft });
      toast("Published");
      await viewConfig(main);
    } catch (err) {
      toast(err.message, true);
      save.textContent = "Save changes"; refreshBar();
    }
  });
}

// ---------------------------------------------------------------- messages
async function viewMessages(main) {
  const st = { status: "all", q: "", items: [], total: 0, offset: 0 };
  const list = el("div", { class: "stack" });
  const more = el("div", { class: "row" });
  const search = el("input", { type: "search", placeholder: "Search messages, names, emails…", "aria-label": "Search messages" });
  const pills = ["all", "new", "read", "resolved"].map((s) => el("button", { class: "pill", type: "button", "aria-pressed": String(s === "all"), text: s[0].toUpperCase() + s.slice(1), onClick: () => { st.status = s; pills.forEach((p, i) => p.setAttribute("aria-pressed", String(["all", "new", "read", "resolved"][i] === s))); load(true); } }));
  let timer, latest = 0, loadingMore = false;
  search.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => { st.q = search.value; load(true); }, 350); });

  async function load(reset) {
    if (!reset && loadingMore) return;
    loadingMore = !reset;
    const mine = ++latest;
    if (reset) { st.items = []; st.offset = 0; list.replaceChildren(el("p", { class: "boot", text: "Loading…" })); }
    try {
      const data = await api("messages_list", { status: st.status === "all" ? undefined : st.status, q: st.q, offset: st.offset });
      if (mine !== latest) return;
      st.items = st.items.concat(data.items); st.total = data.total ?? st.items.length; st.offset = st.items.length;
      draw();
    } catch (err) { if (mine !== latest) return; if (reset) list.replaceChildren(el("div", { class: "error", role: "alert", text: err.message })); else toast(err.message, true); }
    finally { if (mine === latest) loadingMore = false; }
  }

  function draw() {
    list.replaceChildren(...(st.items.length ? st.items.map(card) : [el("div", { class: "empty card", text: "No messages here." })]));
    more.replaceChildren(...(st.items.length < st.total ? [el("button", { class: "btn", type: "button", text: `Load more (${st.total - st.items.length} left)`, onClick: () => load(false) })] : []));
  }

  // A message that leaves the list also leaves the server's filtered results, so the next page starts one earlier.
  function drop(id) {
    st.items = st.items.filter((x) => x.id !== id); st.total = Math.max(0, st.total - 1); st.offset = st.items.length;
    if (!st.items.length && st.total) load(true);
  }
  const bumpInbox = (by) => { if (by) updateInboxCount(Math.max(0, (Number($("#msg-count")?.textContent) || 0) + by)); };

  function card(m) {
    const note = el("textarea", { "aria-label": "Private note", placeholder: "Private note (only you see this)", maxlength: "500" }); note.value = m.draft ?? m.note ?? "";
    note.addEventListener("input", () => { m.draft = note.value; });
    const setStatus = async (status) => { try { await api("message_update", { id: m.id, status }); bumpInbox((status === "new") - (m.status === "new")); m.status = status; if (st.status !== "all" && st.status !== status) drop(m.id); toast("Marked " + status); draw(); } catch (e) { toast(e.message, true); } };
    const email = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(m.email || "") ? m.email : "";
    return el("article", { class: "card msg" }, [
      el("div", { class: "msg-head" }, [
        el("span", { class: "chip " + (m.status === "new" ? "warn" : m.status === "resolved" ? "ok" : "") , text: m.status }),
        el("strong", { text: [m.kind, m.category].filter(Boolean).join(", ") }),
        m.rating ? el("span", { class: "stars", "aria-label": m.rating + " stars", text: "★".repeat(m.rating) + "☆".repeat(5 - m.rating) }) : null,
        el("span", { class: "spacer" }),
        el("span", { class: "msg-meta", title: when(m.created_at), text: ago(m.created_at) }),
      ]),
      el("div", { class: "msg-body", text: m.message }),
      el("div", { class: "msg-meta", text: [m.name, m.email, m.app_version && "v" + m.app_version, m.page].filter(Boolean).join(", ") }),
      el("div", { class: "msg-meta", text: m.user_agent || "" }),
      note,
      el("div", { class: "row" }, [
        m.status !== "read" ? el("button", { class: "btn small", type: "button", text: "Mark read", onClick: () => setStatus("read") }) : null,
        m.status !== "resolved" ? el("button", { class: "btn small", type: "button", text: "Resolve", onClick: () => setStatus("resolved") }) : null,
        m.status !== "new" ? el("button", { class: "btn small", type: "button", text: "Reopen", onClick: () => setStatus("new") }) : null,
        email ? el("a", { class: "btn small", href: "mailto:" + email + "?subject=" + encodeURIComponent("Re: your Scoutwave " + m.kind), text: "Reply by email" }) : null,
        el("button", { class: "btn small", type: "button", text: "Save note", onClick: async () => { try { await api("message_update", { id: m.id, note: note.value }); m.note = note.value; toast("Note saved"); } catch (e) { toast(e.message, true); } } }),
        el("span", { class: "spacer" }),
        el("button", { class: "btn small danger", type: "button", text: "Delete", onClick: async () => { if (!(await confirmDialog({ title: "Delete this message?", message: "This cannot be undone.", ok: "Delete", danger: true }))) return; try { await api("message_delete", { id: m.id }); drop(m.id); if (m.status === "new") bumpInbox(-1); toast("Deleted"); draw(); } catch (e) { toast(e.message, true); } } }),
      ]),
    ]);
  }

  main.replaceChildren(...header("Messages", "Feedback, issue reports and contact messages from the app."), el("div", { class: "filters" }, [...pills, search, el("button", { class: "btn small", type: "button", text: "Mark all new as read", onClick: async () => {
    if (!(await confirmDialog({ title: "Mark every new message as read?", message: "Nothing is deleted.", ok: "Mark all read" }))) return;
    try { const r = await api("messages_mark_read"); toast(`${r.updated} marked read`); updateInboxCount(0); load(true); } catch (e) { toast(e.message, true); }
  } })]), list, more);
  await load(true);
}

// ---------------------------------------------------------------- users
async function viewUsers(main) {
  const params = new URLSearchParams(location.hash.split("?")[1] || "");
  const st = { page: 1, total: null, users: [], q: params.get("q") || "", filter: "all", capped: false };
  const body = el("div", { class: "card tablewrap" });
  const pager = el("div", { class: "row pager" });
  const filter = el("input", { type: "search", placeholder: "Search by email or id…", "aria-label": "Search users", value: st.q });
  let typing;
  filter.addEventListener("input", () => { clearTimeout(typing); typing = setTimeout(() => { st.q = filter.value; st.page = 1; load(); }, 300); });
  const FILTERS = [["all", "All"], ["premium", "Premium"], ["banned", "Banned"], ["inactive", "Inactive 30d+"], ["unconfirmed", "Unconfirmed"]];
  const pills = FILTERS.map(([id, label]) => el("button", { class: "pill", type: "button", "aria-pressed": String(id === st.filter), text: label, onClick: () => { st.filter = id; st.page = 1; pills.forEach((p, i) => p.setAttribute("aria-pressed", String(FILTERS[i][0] === id))); load(); } }));
  const exportBtn = el("button", { class: "btn small", type: "button" }, [icon("download"), "Export CSV"]);
  exportBtn.addEventListener("click", async () => {
    exportBtn.disabled = true;
    try {
      const out = await api("users_export", { q: st.q, filter: st.filter });
      const rows = [["Email", "Signed up", "Last sign-in", "Sign-in methods", "Premium", "Premium until", "Coins", "Confirmed", "Banned until"]];
      for (const x of out.users) rows.push([x.email, x.createdAt, x.lastSignInAt || "", x.providers.join(" "), x.premium ? "yes" : "no", x.premiumUntil || "", x.coins ?? "", x.confirmed ? "yes" : "no", x.bannedUntil || ""]);
      downloadCsv(`scoutwave-users-${new Date().toISOString().slice(0, 10)}.csv`, rows);
      toast(`${out.users.length} user${out.users.length === 1 ? "" : "s"} exported${out.capped ? " (first 5,000 accounts only)" : ""}`);
    } catch (e) { toast(e.message, true); } finally { exportBtn.disabled = false; }
  });

  let latest = 0; // a slow answer to an earlier search must not replace a newer one
  async function load() {
    const mine = ++latest;
    body.replaceChildren(el("p", { class: "boot", text: "Loading…" }));
    try {
      const data = await api("users_search", { q: st.q, filter: st.filter, page: st.page });
      if (mine !== latest) return;
      if (!data.users.length && st.page > 1) { st.page--; return load(); }
      st.users = data.users; st.total = data.total; st.capped = data.capped; draw();
    } catch (e) { if (mine === latest) body.replaceChildren(el("div", { class: "error", role: "alert", text: e.message })); }
  }
  function draw() {
    const rows = st.users;
    const banned = (u) => u.bannedUntil && new Date(u.bannedUntil).getTime() > Date.now();
    body.replaceChildren(rows.length ? el("table", {}, [
      el("thead", {}, [el("tr", {}, ["Email", "Sign-in", "Joined", "Last seen", "Premium", "Coins", "Status", ""].map((h) => el("th", { text: h })))]),
      el("tbody", {}, rows.map((u) => el("tr", {}, [
        el("td", { class: "mono", text: u.email || "(no email)" }),
        el("td", { text: u.providers.join(", ") || "email" }),
        el("td", { title: when(u.createdAt), "data-sort": stamp(u.createdAt), text: ago(u.createdAt) }),
        el("td", { title: when(u.lastSignInAt), "data-sort": stamp(u.lastSignInAt), text: ago(u.lastSignInAt) }),
        el("td", {}, [u.premium ? el("span", { class: "chip ok", title: u.premiumUntil ? "Until " + when(u.premiumUntil) : "No end date", text: u.premiumUntil ? "Until " + new Date(u.premiumUntil).toLocaleDateString() : "Premium" }) : el("span", { class: "chip", text: "No" })]),
        el("td", { class: "mono", text: u.coins == null ? "–" : String(u.coins) }),
        el("td", {}, [banned(u) ? el("span", { class: "chip bad", text: "Banned" }) : el("span", { class: "chip " + (u.confirmed ? "ok" : "warn"), text: u.confirmed ? "Active" : "Unconfirmed" })]),
        el("td", {}, [el("div", { class: "row" }, [
          el("button", { class: "btn small", type: "button", text: "Premium & coins…", onClick: () => manage(u) }),
          banned(u)
            ? el("button", { class: "btn small", type: "button", text: "Unban", onClick: () => act(u, "user_unban") })
            : el("button", { class: "btn small danger", type: "button", text: "Ban…", onClick: () => ban(u) }),
        ])]),
      ]))),
    ]) : el("div", { class: "empty", text: "No users match." }));
    const pages = Math.max(1, Math.ceil((st.total || 0) / 50));
    pager.replaceChildren(
      el("button", { class: "btn small", type: "button", text: "Previous", disabled: st.page <= 1, onClick: () => { st.page--; load(); } }),
      el("span", { class: "sub", text: `Page ${st.page} of ${pages}, ${(st.total ?? 0).toLocaleString()} user${st.total === 1 ? "" : "s"}${st.capped ? " (first 5,000 accounts only)" : ""}` }),
      el("button", { class: "btn small", type: "button", text: "Next", disabled: st.page >= pages, onClick: () => { st.page++; load(); } })
    );
  }
  async function act(u, action, extra = {}) {
    try { await api(action, { id: u.id, ...extra }); toast(action === "user_unban" ? "Unbanned" : "Banned"); await load(); } catch (e) { toast(e.message, true); }
  }
  // Grant or revoke Premium, add or remove coins. A reason is required: it goes in the audit log.
  async function manage(u) {
    const premium = el("select", { id: "mg-prem", "aria-label": "Premium" }, [["keep", "Leave as it is"], ["7", "Grant for 7 days"], ["30", "Grant for 30 days"], ["90", "Grant for 90 days"], ["365", "Grant for a year"], ["perm", "Grant permanently"], ["off", "Revoke Premium"]].map(([v, l]) => el("option", { value: v, text: l })));
    const coins = el("input", { id: "mg-coins", type: "number", step: "1", placeholder: "e.g. 50 or -10", "aria-label": "Coin change" });
    const reason = el("input", { id: "mg-why", type: "text", maxlength: "200", placeholder: "Reason (kept in the audit log)", "aria-label": "Reason" });
    const body = el("div", { class: "stack" }, [
      el("p", { class: "msg-meta", text: `Now: ${u.premium ? "Premium" + (u.premiumUntil ? " until " + new Date(u.premiumUntil).toLocaleDateString() : "") : "no Premium"}, ${u.coins == null ? "no coin balance yet" : u.coins + " coins"}` }),
      el("div", { class: "field" }, [el("label", { for: "mg-prem", text: "Premium" }), premium]),
      el("div", { class: "field" }, [el("label", { for: "mg-coins", text: "Add or remove coins" }), coins]),
      el("div", { class: "field" }, [el("label", { for: "mg-why", text: "Reason" }), reason]),
    ]);
    const ok = await confirmDialog({ title: "Premium & coins for " + (u.email || "this user"), message: "Applies to their account straight away.", ok: "Apply", body });
    if (!ok) return;
    const payload = { id: u.id, reason: reason.value, coinsDelta: coins.value === "" ? 0 : Number(coins.value) };
    if (premium.value === "off") payload.vip = false;
    else if (premium.value === "perm") { payload.vip = true; payload.permanent = true; }
    else if (premium.value !== "keep") { payload.vip = true; payload.days = Number(premium.value); }
    try { await api("entitlement_set", payload); toast("Updated"); await load(); } catch (e) { toast(e.message, true); }
  }
  async function ban(u) {
    const sel = el("select", { "aria-label": "Ban length" }, [["24", "24 hours"], ["168", "7 days"], ["720", "30 days"], ["perm", "Permanently"]].map(([v, l]) => el("option", { value: v, text: l })));
    const dialogBody = el("div", { class: "field" }, [sel]);
    const ok = await confirmDialog({ title: "Ban " + (u.email || "this user") + "?", message: "They will be signed out and unable to sign in until the ban ends.", ok: "Ban", danger: true, body: dialogBody });
    if (ok) act(u, "user_ban", sel.value === "perm" ? { permanent: true } : { hours: Number(sel.value) });
  }

  main.replaceChildren(...header("Users", "Find anyone who has created a Scoutwave account, grant Premium or coins, or export a list.", [exportBtn]), el("div", { class: "filters" }, [filter]), el("div", { class: "filters" }, pills), body, pager);
  await load();
}

// ---------------------------------------------------------------- audit
async function viewAudit(main) {
  const { items } = await api("audit_list", { limit: 300 });
  const st = { q: "", kind: "all" };
  const KINDS = [["all", "All"], ["login", "Sign-ins"], ["change", "Changes"], ["alert", "Warnings"]];
  const isLogin = (a) => a.action.startsWith("login") || a.action.startsWith("session");
  const isAlert = (a) => /failed|locked|replayed|rejected|ip_changed/.test(a.action);
  const keep = (a) => {
    const kind = st.kind === "all" || (st.kind === "login" && isLogin(a)) || (st.kind === "change" && !isLogin(a)) || (st.kind === "alert" && isAlert(a));
    return kind && (!st.q || `${a.actor || ""} ${a.action} ${JSON.stringify(a.detail || {})} ${a.ip || ""}`.toLowerCase().includes(st.q));
  };
  const body = el("div", { class: "card tablewrap" });
  const count = el("span", { class: "sub" });
  function draw() {
    const rows = items.filter(keep);
    count.textContent = `${rows.length} of ${items.length} shown`;
    body.replaceChildren(rows.length ? el("table", {}, [
      el("thead", {}, [el("tr", {}, ["When", "Who", "Action", "Details", "IP"].map((h) => el("th", { text: h })))]),
      el("tbody", {}, rows.map((a) => el("tr", {}, [
        el("td", { title: when(a.at), "data-sort": stamp(a.at), text: ago(a.at) }),
        el("td", { text: a.actor || "" }),
        el("td", {}, [el("code", { text: a.action })]),
        el("td", { class: "audit-detail", text: a.detail && Object.keys(a.detail).length ? JSON.stringify(a.detail).slice(0, 300) : "" }),
        el("td", { class: "mono", text: a.ip || "" }),
      ]))),
    ]) : el("div", { class: "empty", text: items.length ? "Nothing matches." : "Nothing recorded yet." }));
  }
  const pills = KINDS.map(([id, label]) => el("button", { class: "pill", type: "button", "aria-pressed": String(id === st.kind), text: label, onClick: () => { st.kind = id; pills.forEach((p, i) => p.setAttribute("aria-pressed", String(KINDS[i][0] === id))); draw(); } }));
  const search = el("input", { type: "search", placeholder: "Search actions, details, IP addresses…", "aria-label": "Search the audit log" });
  search.addEventListener("input", () => { st.q = search.value.toLowerCase(); draw(); });
  const exportBtn = el("button", { class: "btn small", type: "button", onClick: () => {
    downloadCsv(`scoutwave-audit-${new Date().toISOString().slice(0, 10)}.csv`, [["When", "Who", "Action", "Details", "IP"], ...items.filter(keep).map((a) => [a.at, a.actor || "", a.action, a.detail && Object.keys(a.detail).length ? JSON.stringify(a.detail) : "", a.ip || ""])]);
  } }, [icon("download"), "Export CSV"]);
  main.replaceChildren(...header("Audit log", "Every sign-in and change made from this dashboard.", [exportBtn]), el("div", { class: "filters" }, [...pills, search]), body, count);
  draw();
}

// ---------------------------------------------------------------- security
const EVENT_LABELS = {
  login: "Signed in", "login.failed": "Failed sign-in attempt", "login.locked": "Sign-in locked after repeated failures",
  "login.replayed_code": "Authenticator code reused (blocked)", "session.rejected": "Session ended: different browser or network",
  "session.ip_changed": "Session continued from a new IP address", "session.revoked": "Session ended from this page", "sessions.revoke_all": "Signed out everywhere",
};
async function viewSecurity(main) {
  const r = await api("security_overview");
  const item = (ok, title, detail) => el("div", { class: "check " + (ok ? "ok" : "bad") }, [el("strong", { text: (ok ? "On: " : "Off: ") + title }), el("span", { class: "sub", text: detail })]);

  const revoke = async (id, current) => {
    try { await api("session_revoke", { id }); if (current) { logout("You signed out this session."); return; } toast("Session ended."); route(); } catch (err) { toast(err.message, true); }
  };
  const everywhere = el("button", { class: "btn small", type: "button", text: "Sign out everywhere" });
  everywhere.addEventListener("click", async () => {
    if (!(await confirmDialog({ title: "Sign out everywhere?", message: "This ends every admin session, including this one.", ok: "Sign out everywhere", danger: true }))) return;
    everywhere.disabled = true;
    try { await api("sessions_revoke_all"); logout("All sessions were ended. Sign in again."); } catch (err) { toast(err.message, true); everywhere.disabled = false; }
  });

  main.replaceChildren(
    ...header("Security", "How the admin sign-in is protected, who is signed in, and what has been tried."),
    el("div", { class: "stack" }, [
      r.protectionsActive && !r.degradedSession ? null : el("div", { class: "card notice bad" }, [el("strong", { text: "Reduced protection" }), el("p", { class: "sub", text: "A one-time update is needed for full sign-in protection. Until then sessions can't be listed or revoked." })]),
      el("div", { class: "card" }, [
        el("h2", { text: "Sign-in protection" }),
        item(true, "Listed admin emails only", "Sign in to Scoutwave with a confirmed email on the admin list."),
        item(r.protectionsActive, `Server-side sessions, ${r.idleMinutes}-minute idle limit`, "Tied to the browser that signed in" + (r.bindIp ? " and its network (ADMIN_BIND_IP)" : "; set ADMIN_BIND_IP=1 to tie them to the network as well") + ". Revocable below."),
      ]),
      el("div", { class: "card" }, [
        el("h2", { text: "Page protection (Content-Security-Policy)" }),
        el("p", { class: "sub", text: "The app only runs its own scripts, so injected code can't run, and it can only talk to the services it needs. Browsers report anything it blocks; a healthy site shows none." }),
        Object.keys(r.csp || {}).length
          ? el("p", { class: "sub", text: "Blocked in the last 14 days: " + Object.entries(r.csp).map(([k, n]) => `${k} ${n}`).join(", ") + ". A sudden jump right after a deploy usually means something legitimate is being blocked; the header is in vercel.json." })
          : el("p", { class: "sub", text: "Nothing blocked in the last 14 days." }),
      ]),
      el("div", { class: "card tablewrap" }, [
        el("h2", { text: "Active sessions" }),
        r.sessions.length ? el("table", {}, [
          el("thead", {}, [el("tr", {}, ["Device", "Address", "Signed in", "Last active", ""].map((x) => el("th", { text: x })))]),
          el("tbody", {}, r.sessions.map((x) => el("tr", {}, [
            el("td", { text: x.device + (x.current ? " (this one)" : "") }), el("td", {}, [el("code", { text: x.ip || "–" })]), el("td", { "data-sort": stamp(x.createdAt), text: ago(x.createdAt) }), el("td", { "data-sort": stamp(x.lastSeen), text: ago(x.lastSeen) }),
            el("td", {}, [el("button", { class: "btn small", type: "button", text: x.current ? "Sign out" : "End", onClick: () => revoke(x.id, x.current) })]),
          ]))),
        ]) : el("div", { class: "empty", text: r.protectionsActive ? "No active sessions." : "Sessions can't be listed until the migration is run." }),
        el("div", { class: "row" }, [everywhere]),
      ]),
      el("div", { class: "card tablewrap" }, [
        el("h2", { text: "Recent sign-in activity" }),
        r.events.length ? el("table", {}, [
          el("thead", {}, [el("tr", {}, ["When", "What", "Address"].map((x) => el("th", { text: x })))]),
          el("tbody", {}, r.events.map((e) => el("tr", {}, [el("td", { "data-sort": stamp(e.at), text: ago(e.at) }), el("td", { text: EVENT_LABELS[e.action] || e.action }), el("td", {}, [el("code", { text: e.ip || "–" })])]))),
        ]) : el("div", { class: "empty", text: "Nothing recorded yet." }),
      ]),
    ])
  );
}

// ---------------------------------------------------------------- placements
const SLOT_NAMES = { news_list: "In the news list", news_top: "Top of a story", news_inline: "Middle of a story", news_bottom: "End of a story" };
const rate = (v) => (v == null ? "–" : (v * 100).toFixed(v < 0.1 ? 2 : 1) + "%");

let placementSection = "results";
async function viewPlacements(main) {
  const r = await api("placements_report");
  if (!r.ready) {
    main.replaceChildren(...header("Placements", "How often each ad or promotion space is seen and tapped."), el("div", { class: "card" }, [el("p", { class: "sub", text: "Counting isn't switched on yet." })]));
    return;
  }
  const stat = (num, lbl) => el("div", { class: "card stat" }, [el("div", { class: "num", text: num }), el("div", { class: "lbl", text: lbl })]);
  const stateTone = { live: "ok", scheduled: "warn", ended: "bad", off: "" };
  // Three sections, matching the Predictions page. The open one survives a refresh.
  const SECTIONS = [
    ["results", "Overview", [
      el("div", { class: "grid" }, [stat(String(r.totals.views), "Views"), stat(String(r.totals.clicks), "Taps"), stat(rate(r.totals.ctr), "Tap rate")]),
      barChart({ title: "Views per day", days: r.days, stacks: [{ label: "Views", key: "views", tone: "tone-a" }], hint: "A view is counted when at least half of the space has been on screen for a second, once per visit. People who send Do Not Track or Global Privacy Control are not counted, so real figures are a little higher." }),
      barChart({ title: "Taps per day", days: r.days, stacks: [{ label: "Taps", key: "clicks", tone: "tone-c" }] }),
    ]],
    ["spaces", "Spaces", [el("div", { class: "card tablewrap" }, [
        el("h2", { text: "By space" }),
        el("table", {}, [
          el("thead", {}, [el("tr", {}, ["Space", "State", "Headline", "Views", "Taps", "Tap rate"].map((x) => el("th", { text: x })))]),
          el("tbody", {}, r.slots.map((s) => el("tr", {}, [
            el("td", { text: SLOT_NAMES[s.slot] || s.slot }),
            el("td", {}, [el("span", { class: "check " + (stateTone[s.state] || ""), text: s.label })]),
            el("td", { text: s.headline || "–" }), el("td", { text: String(s.views) }), el("td", { text: String(s.clicks) }), el("td", { text: rate(s.ctr) }),
          ]))),
        ]),
        el("div", { class: "row" }, [el("button", { class: "btn small", type: "button", text: "Edit spaces in Remote config", onClick: () => { location.hash = "#/config"; } })]),
      ])]],
    ["campaigns", "Campaigns", [el("div", { class: "card tablewrap" }, [
        el("h2", { text: "By campaign" }),
        r.slots.some((s) => s.campaigns.length) ? el("table", {}, [
          el("thead", {}, [el("tr", {}, ["Space", "Campaign", "Views", "Taps", "Tap rate"].map((x) => el("th", { text: x })))]),
          el("tbody", {}, r.slots.flatMap((s) => s.campaigns.map((c) => el("tr", {}, [el("td", { text: SLOT_NAMES[s.slot] || s.slot }), el("td", { text: (c.title || "") + (c.current ? "" : "") + " (" + c.campaign + ")" }), el("td", { text: String(c.views) }), el("td", { text: String(c.clicks) }), el("td", { text: rate(c.ctr) })])))),
        ]) : el("div", { class: "empty", text: "Nothing counted yet. Switch a space on and open a story." }),
        el("p", { class: "sub", text: "Changing a space's headline or link starts a new campaign, so each version has its own figures." }),
      ])]],
  ];
  const panels = SECTIONS.map(([, , items]) => el("div", { class: "stack" }, items));
  const show = (id) => {
    placementSection = id;
    SECTIONS.forEach(([key], i) => { panels[i].hidden = key !== id; tabs[i].setAttribute("aria-pressed", String(key === id)); });
  };
  const tabs = SECTIONS.map(([id, label]) => el("button", { class: "pill", type: "button", text: label, onClick: () => show(id) }));
  show(placementSection);

  main.replaceChildren(
    ...header("Placements", "How often each ad or promotion space is seen and tapped, last 30 days. Counts only: no person, device or address is stored."),
    el("div", { class: "filters section-tabs", role: "group", "aria-label": "Placement sections" }, tabs),
    ...panels
  );
}

// ---------------------------------------------------------------- seo
async function viewSeo(main) {
  const first = await api("seo_audit", { siteOnly: true });
  const s = first.site;
  const check = (ok, title, detail) => el("div", { class: "check " + (ok ? "ok" : "bad") }, [el("strong", { text: (ok ? "OK: " : "Fix: ") + title }), el("span", { class: "sub", text: detail })]);
  const box = el("textarea", { id: "seo-paths", rows: "4", placeholder: "/club/529-barcelona\n/player/276-neymar\n/match/1234567" });
  const out = el("div", { class: "stack" });
  const run = el("button", { class: "btn small", type: "button", text: "Check these pages" });
  const runSample = el("button", { class: "btn small", type: "button", text: "Check a standard sample" });

  const show = (pages) => {
    out.replaceChildren(...pages.map((p) => {
      const errors = p.issues.filter((i) => i.level === "error").length, warns = p.issues.length - errors;
      const state = p.redirect ? "Redirects to " + p.redirect : p.status === 404 ? "404 Not found" : errors ? errors + " problem" + (errors > 1 ? "s" : "") : warns ? warns + " suggestion" + (warns > 1 ? "s" : "") : "No issues";
      return el("div", { class: "card" }, [
        el("h2", {}, [el("code", { text: p.path })]),
        el("p", { class: "sub", text: `${p.status}: ${state}` + (p.title ? `. Title (${p.title.length}): ${p.title}` : "") }),
        p.title ? el("p", { class: "sub", text: `Description (${p.description.length}): ${p.description}` }) : null,
        p.title ? el("p", { class: "sub", text: `Headings ${p.h1s}, internal links ${p.links}, readable text ${p.textLength} characters, structured data: ${p.types.join(", ") || "none"}` }) : null,
        ...p.issues.map((i) => el("div", { class: "check " + (i.level === "error" ? "bad" : "warn"), }, [el("strong", { text: (i.level === "error" ? "Problem: " : "Suggestion: ") + i.code }), el("span", { class: "sub", text: i.message })])),
      ]);
    }));
  };
  const go = async (button, paths) => {
    button.disabled = true;
    try { show((await api("seo_audit", { paths })).pages); } catch (err) { toast(err.message, true); }
    button.disabled = false;
  };
  run.addEventListener("click", () => go(run, box.value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean)));
  runSample.addEventListener("click", () => go(runSample, []));

  main.replaceChildren(
    ...header("SEO", "What search engines and link previews see, and whether the setup is complete."),
    el("div", { class: "stack" }, [
      el("div", { class: "card" }, [
        el("h2", { text: "Site setup" }),
        check(s.siteUrlSet && s.https, "Public address (SITE_URL)", s.siteUrlSet ? s.origin : "Set SITE_URL to your https address so canonical links, sitemaps and link previews never use a preview address."),
        check(s.googleVerification, "Google Search Console", s.googleVerification ? "Verification tag is set." : "Add GOOGLE_SITE_VERIFICATION (the content of the verification tag) to claim the site, then submit /sitemap.xml."),
        check(s.bingVerification, "Bing Webmaster Tools", s.bingVerification ? "Verification tag is set." : "Optional: add BING_SITE_VERIFICATION. Bing also powers several other search engines."),
        check(s.footballApi, "Football data for club, player, venue and match pages", s.footballApi ? "Connected." : "Without it those pages are served with titles only."),
        check(s.newsApi, "News for the news sitemap and feed", s.newsApi ? "Connected." : "Without NEWS_ACCESS the news sitemap and /feed.xml are empty."),
        el("p", { class: "sub", text: `Crawlers have used ${s.crawlerCallsToday} of ${s.crawlerCallsCap} football API requests today (SEO_MAX_CALLS_PER_DAY). Club pages in the sitemap: ${s.clubsInSitemap ? "on" : "off (SITEMAP_CLUBS=1)"}. AI crawlers: ${s.aiCrawlers} (AI_CRAWLERS).` }),
        el("p", { class: "sub", text: "Sitemap index: /sitemap.xml. News feed: /feed.xml. Site summary for AI assistants: /llms.txt." }),
      ]),
      el("div", { class: "card" }, [
        el("h2", { text: "Check pages" }),
        el("p", { class: "sub", text: "Shows each page as a search engine receives it and lists problems (missing or overlong titles and descriptions, wrong canonical, accidental noindex, missing headings or structured data, thin content). Every check of a club, player, match or league page uses football API requests, counted against the crawler limit above." }),
        el("div", { class: "field" }, [el("label", { for: "seo-paths", text: "Addresses, one per line (up to 8)" }), box]),
        el("div", { class: "row" }, [run, runSample]),
      ]),
      out,
    ])
  );
}

// ---------------------------------------------------------------- errors
const SERVICE_NAMES = { football: "Football data API", news: "News API", predict: "Prediction job", ai: "DeepSeek AI", goal: "GOAL API", kickoff: "KickoffAPI", highlightly: "Highlightly" };
async function viewErrors(main) {
  const r = await api("errors_overview");
  if (!r.ready) {
    main.replaceChildren(...header("Errors", "Why the services we depend on failed.", [refreshButton()]), el("div", { class: "card" }, [el("h2", { text: "Not recording yet" }), el("p", { class: "sub", text: r.note })]));
    return;
  }
  const stat = (num, lbl) => el("div", { class: "card stat" }, [el("div", { class: "num", text: num }), el("div", { class: "lbl", text: lbl })]);
  const tone = (k) => (["banned", "key", "config", "quota"].includes(k) ? "bad" : k === "other" ? "" : "warn");
  // Reloads itself every 30 seconds while this page is open, visible and in recent use.
  const again = () => setTimeout(() => {
    if (!main.isConnected) return; // another page was opened, or Refresh drew a new one
    if (document.hidden || Date.now() - lastActive > 600000) return again();
    viewErrors(main).catch(again);
  }, 30000);
  again();
  main.replaceChildren(
    ...header("Errors", "Why the services we depend on failed, in their own words. People using the app only ever see a plain “try again” message; the real reason is shown here and nowhere else.", [refreshButton()]),
    el("div", { class: "stack" }, [
      el("p", { class: "sub", text: "Updates every 30 seconds. Last update " + new Date().toLocaleTimeString() + "." }),
      el("div", { class: "grid" }, [
        stat(String(r.last24h), "Different problems in the last 24 hours"),
        stat(r.total14d.toLocaleString(), "Failed requests, 14 days"),
      ]),
      barChart({ title: "Failed requests per day", days: r.days, stacks: [{ label: "Errors", key: "errors", tone: "tone-d" }], hint: "Counted on the server whenever the football, news or AI provider refuses or doesn't answer." }),
      el("div", { class: "card tablewrap" }, [el("h2", { text: "Problems, last 14 days" }), r.problems.length ? el("table", {}, [
        el("thead", {}, [el("tr", {}, ["What", "Reason from the provider", "Times", "Last seen"].map((x) => el("th", { text: x })))]),
        el("tbody", {}, r.problems.map((p) => el("tr", {}, [
          el("td", {}, [el("strong", { text: SERVICE_NAMES[p.source] || p.source }), el("br"), el("span", { class: "chip " + tone(p.kind), text: p.label }), " ", el("code", { text: p.endpoint })]),
          el("td", {}, [el("span", { text: p.reason }), p.status ? el("small", { class: "sub", text: " (HTTP " + p.status + ")" }) : null]),
          el("td", { text: String(p.count) }),
          el("td", { "data-sort": stamp(p.lastAt), text: when(p.lastAt) }),
        ]))),
      ]) : el("div", { class: "empty", text: "No failures recorded. If something looks broken, the next failure will show up here with its reason." })]),
    ])
  );
}

// ---------------------------------------------------------------- usage
// A bar chart made of plain elements (the page's CSP forbids inline styles and scripts; setting
// style from script is allowed). stacks: [{ label, key, tone }] drawn bottom to top.
function barChart({ title, days, stacks, hint, format = (v) => String(v) }) {
  const totals = days.map((d) => stacks.reduce((t, s) => t + (d[s.key] || 0), 0));
  const max = Math.max(1, ...totals);
  const cols = days.map((d, i) => {
    const col = el("div", { class: "chart-col", title: `${d.day}: ` + stacks.map((s) => `${s.label} ${format(d[s.key] || 0)}`).join(", ") }, []);
    const stack = el("div", { class: "chart-stack" }, []);
    stack.style.height = Math.round((totals[i] / max) * 100) + "%";
    for (const s of stacks) {
      const v = d[s.key] || 0;
      if (!v) continue;
      const seg = el("div", { class: "chart-seg " + s.tone }, []);
      seg.style.flexGrow = String(v);
      stack.append(seg);
    }
    col.append(el("div", { class: "chart-area" }, [stack]), el("div", { class: "chart-day", text: d.day.slice(8) + "/" + d.day.slice(5, 7) }));
    return col;
  });
  return el("div", { class: "card" }, [
    el("h2", { text: title }),
    el("div", { class: "legend" }, stacks.map((s) => el("span", { class: "legend-item" }, [el("i", { class: "legend-dot " + s.tone }), s.label]))),
    el("div", { class: "chart" }, cols),
    hint ? el("p", { class: "sub", text: hint }) : null,
  ]);
}

async function viewUsage(main) {
  const u = await api("usage_overview");
  const pctOrDash = (v) => (v == null ? "–" : Math.round(v * 100) + "%");
  const stat = (num, lbl) => el("div", { class: "card stat" }, [el("div", { class: "num", text: num }), el("div", { class: "lbl", text: lbl })]);
  const rate = (key) => u.days.map((d) => ({ day: d.day, [key]: d[key] == null ? 0 : Math.round(d[key] * 100) }));
  const top = u.endpoints[0];
  const checkBtn = el("button", { class: "btn primary small", type: "button", text: "Check now", onClick: async () => {
    checkBtn.disabled = true; checkBtn.textContent = "Checking…";
    try {
      const { checks } = await api("usage_check");
      const failed = checks.filter((c) => c.error);
      toast(failed.length ? failed.map((c) => `${c.name}: ${c.error}`).join(". ") : `All ${checks.length} services answered.`, failed.length > 0);
      route();
    } catch (err) { toast(err.message, true); checkBtn.disabled = false; checkBtn.textContent = "Check now"; }
  } });
  main.replaceChildren(
    ...header("APIs", "What each service is for, what it has left, and football requests over the last 14 days."),
    el("div", { class: "stack" }, [
      el("div", { class: "card tablewrap" }, [el("h2", { text: "Requests remaining" }),
        el("p", { class: "sub", text: `Page loaded ${new Date().toLocaleTimeString("en-GB")}. Check now asks each service again; apart from API-Football, that uses a little of its allowance.` }),
        u.footballError ? el("p", { class: "sub", text: "API-Football: " + u.footballError }) : null,
        checkBtn, el("table", {}, [
        el("thead", {}, [el("tr", {}, ["API", "Used for", "Remaining", "Last reported"].map((x) => el("th", { text: x })))]),
        el("tbody", {}, [...(u.quotas || [])].sort((a, b) => Number(b.configured) - Number(a.configured)).map((x) => el("tr", {}, [
          el("td", {}, [el("strong", { text: x.name })]),
          el("td", { text: { "API-Football": "Scores, standings, lineups, predictions", "News (TheNewsAPI)": "News", "GOAL API": "Day and live match lists", KickoffAPI: "Day and live match lists", Highlightly: "Match lists and video highlights" }[x.name] || "" }),
          el("td", { text: !x.configured ? "Not set up" : x.remaining == null ? "Not reported yet" : x.remaining.toLocaleString() + (x.limit ? " of " + x.limit.toLocaleString() : "") }),
          el("td", { text: x.configured && x.at ? when(x.at) : "–" }),
        ]))),
      ])]),
      el("div", { class: "grid" }, [
        stat(u.footballLeft?.total == null ? "–" : u.footballLeft.total.toLocaleString(), "Football requests left, all APIs combined"),
        stat(u.totals.calls14d.toLocaleString(), "Provider requests, 14 days"),
        stat(pctOrDash(u.totals.deviceHitRate14d), "Lookups answered on the device, 14 days"),
        stat(top ? top.endpoint : "–", top ? `Most-used endpoint (${top.calls.toLocaleString()} requests)` : "Most-used endpoint"),
      ]),
      barChart({ title: "Football API requests per day", days: u.days, stacks: [{ label: "The app", key: "proxy", tone: "tone-a" }, { label: "Prediction jobs", key: "cron", tone: "tone-b" }], hint: "Counted when a request actually reaches the football provider. Requests answered by the shared cache don't appear here, which is the point." }),
      barChart({ title: "Cache hit rate: on the device", days: rate("deviceHitRate"), stacks: [{ label: "% answered without asking the server", key: "deviceHitRate", tone: "tone-a" }], format: (v) => v + "%", hint: "Share of the app's data lookups answered from memory or the copy saved on the phone. Days with fewer than 20 reported lookups are left blank." }),
      barChart({ title: "Cache hit rate: shared edge cache (estimate)", days: rate("edgeHitRate"), stacks: [{ label: "% of server lookups that didn't reach the provider", key: "edgeHitRate", tone: "tone-b" }], format: (v) => v + "%", hint: "Estimated from what the apps report versus what reached the provider, so it is only as complete as those reports." }),
      el("div", { class: "card tablewrap" }, [el("h2", { text: "Busiest endpoints, 14 days" }), u.endpoints.length ? el("table", {}, [
        el("thead", {}, [el("tr", {}, ["Endpoint", "Requests"].map((x) => el("th", { text: x })))]),
        el("tbody", {}, u.endpoints.map((e) => el("tr", {}, [el("td", {}, [el("code", { text: e.endpoint })]), el("td", { text: e.calls.toLocaleString() })]))),
      ]) : el("div", { class: "empty", text: "Nothing counted yet. Use the app and check back." })]),
    ])
  );
}

// ---------------------------------------------------------------- predictions
const pc = (v) => (v == null ? "–" : Math.round(v * 1000) / 10 + "%");
const dec = (v, d = 3) => (v == null ? "–" : Number(v).toFixed(d));

let predictionSection = "summary";
async function viewPredictions(main) {
  const r = await api("predictions_overview");
  const h = r.headline || {};
  const c = r.counts || {};
  const stat = (num, lbl) => el("div", { class: "card stat" }, [el("div", { class: "num", text: num }), el("div", { class: "lbl", text: lbl })]);

  const runJob = async (task, button) => {
    button.disabled = true;
    button.classList.add("loading");
    button.setAttribute("aria-busy", "true");
    try {
      let { result } = await api("predictions_run", { task });
      // One run stops at the server's time limit: carry on while matches are left and runs still make progress.
      for (let last = result; task === "predict" && last.uncovered > 0 && last.predicted > 0;) {
        toast(`${result.predicted} recorded, ${last.uncovered} left. Keep this page open.`);
        last = (await api("predictions_run", { task })).result;
        result = { ...last, predicted: result.predicted + last.predicted, callsUsed: result.callsUsed + last.callsUsed };
      }
      toast(task === "predict"
        ? (result.why
          ? `${result.failed ? "Nothing recorded" : "Nothing new to record"}: ${result.why}.`
          : result.skipped
          ? `Nothing recorded: ${result.skipped}.`
          : `Recorded ${result.predicted} prediction${result.predicted === 1 ? "" : "s"} for the next ${result.daysReached || result.days} day${(result.daysReached || result.days) === 1 ? "" : "s"} (${result.callsUsed} football API calls${result.mode === "match" ? ", one per match" : ""}${result.uncovered ? `; ${result.uncovered} match${result.uncovered === 1 ? "" : "es"} wait for the next run` : ""}).${result.daysNote ? " " + result.daysNote + "." : ""}`)
        : `Graded ${result.gradedMatches} of ${result.matches ?? 0} waiting matches (${result.callsUsed} API-Football calls${result.fromBackup ? ", backup sources used" : ""}).${result.reason ? " " + result.reason + "." : ""}`, (task === "predict" && (result.skipped || result.failed)) || (task === "grade" && result.matches && !result.gradedMatches) ? true : undefined);
      route();
    } catch (err) { toast(err.message, true); button.disabled = false; button.classList.remove("loading"); button.removeAttribute("aria-busy"); }
  };
  const predictBtn = el("button", { class: "btn small", type: "button", text: "Record predictions now" });
  const gradeBtn = el("button", { class: "btn small", type: "button", text: "Grade finished matches now" });
  predictBtn.addEventListener("click", () => runJob("predict", predictBtn));
  gradeBtn.addEventListener("click", () => runJob("grade", gradeBtn));

  // Re-predict chosen days with DeepSeek. One request handles what it can in under a minute, so keep asking until done.
  const utcDay = (ahead) => new Date(Date.now() + ahead * 86400000).toISOString().slice(0, 10);
  const dayInput = (id, value) => el("input", { id, type: "date", value, min: utcDay(0), max: utcDay(13) });
  const fromInput = dayInput("re-from", utcDay(0));
  const toInput = dayInput("re-to", "");
  const redoStatus = el("p", { class: "sub", role: "status" });
  const redoBtn = el("button", { class: "btn small", type: "button", text: "Re-predict matches" });
  redoBtn.addEventListener("click", async () => {
    const from = fromInput.value, to = toInput.value || from;
    if (!from) return toast("Choose a date first.", true);
    const label = from === to ? from : `${from} to ${to}`;
    if (!(await confirmDialog({ title: "Re-predict these matches?", message: `Matches on ${label} (UTC) that haven't kicked off get a new DeepSeek pick. It replaces the old one, which people may already have seen, and uses DeepSeek credit.`, ok: "Re-predict" }))) return;
    redoBtn.disabled = true;
    let done = 0, since = null, last = null;
    try {
      do {
        redoStatus.textContent = `Re-predicting ${label}: ${done} done. Keep this page open.`;
        last = (await api("predictions_run", { task: "repredict", from, to, since })).result;
        since = last.since;
        done += last.predicted || 0;
      } while (last.uncovered > 0 && last.predicted > 0);
      redoStatus.textContent = last.uncovered > 0 ? `Re-predicted ${done}. ${last.uncovered} left unchanged: ${last.why || "DeepSeek did not answer for them"}. Try again.`
        : last.failed ? `Nothing re-predicted: ${last.why}.`
        : `Re-predicted ${done} match${done === 1 ? "" : "es"} for ${label}.`;
      if (last.sourceErrors?.length) redoStatus.textContent += " Some match sources could not be read, so the list may be incomplete.";
    } catch (err) { redoStatus.textContent = `Stopped after ${done}: ${err.message}`; }
    redoBtn.disabled = false;
  });
  const redoCard = el("div", { class: "card" }, [
    el("h2", { text: "Re-predict with DeepSeek" }),
    el("p", { class: "sub", text: "Pick one date, or add a last date for a range. Dates are UTC." }),
    el("div", { class: "row" }, [
      el("div", { class: "field" }, [el("label", { for: "re-from", text: "Date" }), fromInput]),
      el("div", { class: "field" }, [el("label", { for: "re-to", text: "Last date (optional)" }), toInput]),
      redoBtn,
    ]),
    redoStatus,
  ]);

  const calTable = (title, rows) => el("div", { class: "card tablewrap" }, [el("h2", { text: title }), rows.length ? el("table", {}, [
    el("thead", {}, [el("tr", {}, ["We said", "Matches", "Said on average", "Actually happened"].map((x) => el("th", { text: x })))]),
    el("tbody", {}, rows.map((b) => el("tr", {}, [el("td", { text: Math.round(b.from * 100) + "–" + Math.round(b.to * 100) + "%" }), el("td", { text: String(b.n) }), el("td", { text: pc(b.predicted) }), el("td", { text: pc(b.actual) })]))),
  ]) : el("div", { class: "empty", text: "Needs graded matches." })]);

  const versus = (name, v) => {
    if (!v || !v.n) return el("div", { class: "card" }, [el("h2", { text: "Scoutwave vs " + name }), el("p", { class: "sub", text: "No bookmaker odds recorded yet (set PREDICT_ODDS=1)." })]);
    const row = (label, a, b, fmt) => el("tr", {}, [el("td", { text: label }), el("td", { text: fmt(a) }), el("td", { text: fmt(b) })]);
    return el("div", { class: "card tablewrap" }, [el("h2", { text: `Scoutwave vs ${name}, ${v.n} matches` }), el("table", {}, [
      el("thead", {}, [el("tr", {}, ["", "Scoutwave", name].map((x) => el("th", { text: x })))]),
      el("tbody", {}, [
        v.probs.n ? row(`Brier score, lower is better (${v.probs.n} matches)`, v.probs.scoutwave.brier, v.probs.other.brier, (x) => dec(x)) : null,
        v.probs.n ? row("Log loss, lower is better", v.probs.scoutwave.logLoss, v.probs.other.logLoss, (x) => dec(x)) : null,
        v.probs.n ? row("Winner picked right", v.probs.scoutwave.winner, v.probs.other.winner, pc) : null,
        v.scores.n ? row(`Exact score (${v.scores.n} matches)`, v.scores.scoutwave.exact, v.scores.other.exact, pc) : null,
        v.scores.n ? row("Real score in top 3", v.scores.scoutwave.top3, v.scores.other.top3, pc) : null,
        v.scores.n ? row("Real score in top 5", v.scores.scoutwave.top5, v.scores.other.top5, pc) : null,
      ]),
    ])]);
  };

  // The current model against an older version, on the matches both predicted (same data, same scoring).
  const modelCard = (current, m) => {
    if (!m.n) return el("div", { class: "card" }, [el("h2", { text: `${current} vs ${m.model}` }), el("p", { class: "sub", text: `${m.model} is recorded beside ${current} on the same matches. Nothing graded on both yet.` })]);
    const row = (label, a, b, fmt) => el("tr", {}, [el("td", { text: label }), el("td", { text: fmt(a) }), el("td", { text: fmt(b) })]);
    return el("div", { class: "card tablewrap" }, [el("h2", { text: `${current} vs ${m.model}, ${m.n} matches both predicted` }), el("table", {}, [
      el("thead", {}, [el("tr", {}, ["", current, m.model].map((x) => el("th", { text: x })))]),
      el("tbody", {}, [
        row("Log loss, lower is better", m.current.logLoss, m.other.logLoss, (x) => dec(x)),
        row("Brier score, lower is better", m.current.brier, m.other.brier, (x) => dec(x)),
        row("Winner picked right", m.current.winnerAccuracy, m.other.winnerAccuracy, pc),
        row("Over/under 2.5 right", m.current.overUnderAccuracy, m.other.overUnderAccuracy, pc),
        row("Both teams score right", m.current.bttsAccuracy, m.other.bttsAccuracy, pc),
        row("Exact score", m.current.exactScore, m.other.exactScore, pc),
        row("Real score in top 3", m.current.top3Score, m.other.top3Score, pc),
        row("Real score in top 5", m.current.top5Score, m.other.top5Score, pc),
      ]),
    ]), el("p", { class: "sub", text: "Judge by log loss over a few hundred matches. A few dozen is mostly luck." })]);
  };

  // Half time: recorded settings against the fixed 45% split, on the same matches.
  const halfCard = (d) => {
    if (!d?.current?.n) return el("div", { class: "card" }, [el("h2", { text: "Half time and HT/FT" }), el("p", { class: "sub", text: "Needs graded matches with a half-time score." })]);
    const row = (label, key, fmt) => el("tr", {}, [el("td", { text: label }), el("td", { text: fmt(d.current[key]) }), el("td", { text: fmt(d.baseline[key]) })]);
    return el("div", { class: "card tablewrap" }, [el("h2", { text: `Half time and HT/FT, ${d.current.n} matches` }), el("table", {}, [
      el("thead", {}, [el("tr", {}, ["", "Recorded", "Fixed 45%"].map((x) => el("th", { text: x })))]),
      el("tbody", {}, [
        row("Half-time RPS, lower is better", "rps", dec), row("Half-time log loss, lower is better", "logLoss", dec),
        row("Likeliest half-time result right", "pickCorrect", pc), row("HT/FT log loss, lower is better", "htftLogLoss", dec),
        row("Likeliest HT/FT right", "htftCorrect", pc), row("Real HT/FT in top 3", "htftTop3", pc),
      ]),
    ]), el("p", { class: "sub", text: `Picks as shown in the app: half time ${pc(d.shownPick.ht)}, HT/FT ${pc(d.shownPick.htft)}.` }),
    ...(d.external.sources.map((s) => el("p", { class: "sub", text: `${s.source}, ${s.n} half-time tips: right ${pc(s.pick)}, Scoutwave on the same matches ${pc(s.ours)}.` })))]);
  };

  // Four sections by job: run it, browse the matches, judge the model, manage what the AI reads.
  const latestGraded = el("div", { class: "card tablewrap" }, [el("h2", { text: "Latest graded" }), r.recent?.length ? stackTable(el("table", {}, [
        el("thead", {}, [el("tr", {}, ["Kick-off", "Match", "Our pick", "Result", "Real score ranked", "Correct score", "O/U 2.5", "BTTS", "Safer pick"].map((x) => el("th", { text: x })))]),
        el("tbody", {}, r.recent.map((m) => el("tr", {}, [
          el("td", { "data-sort": stamp(m.kickoff), text: when(m.kickoff) }),
          el("td", {}, [el("strong", { text: `${m.home} v ${m.away}` }), el("small", { class: "block muted", text: m.league || "" })]),
          el("td", { text: m.pick === "home" ? m.home : m.pick === "away" ? m.away : m.pick === "draw" ? "Draw" : "–" }),
          el("td", {}, [el("span", { class: "chip " + (m.pickCorrect ? "ok" : "bad"), text: `${m.score} ${m.pickCorrect ? "✓" : "✗"}` })]),
          el("td", { text: m.topScoreRank ? "#" + m.topScoreRank : "outside grid" }),
          ...[m.exact, m.overCorrect, m.bttsCorrect, m.safeHit].map((v) => el("td", { text: v == null ? "–" : v ? "✓" : "✗" })),
        ]))),
      ])) : el("div", { class: "empty", text: "Nothing graded yet." })]);
  const group = (title, note, ...items) => el("section", { class: "stack" }, [
    el("div", { class: "group-head" }, [el("h2", { text: title }), el("p", { class: "sub", text: note })]), ...items,
  ]);
  const job = (title, note, button) => el("div", { class: "card job" }, [el("h2", { text: title }), el("p", { class: "sub", text: note }), button]);
  const SECTIONS = [
    ["summary", "Overview", [
      el("div", { class: "grid three" }, [stat(String(c.total ?? 0), "Matches tracked"), stat(String(c.pending ?? 0), "Waiting for a result"), stat(String(c.graded ?? 0), "Graded")]),
      el("div", { class: "grid wide" }, [
        job("1. Record", "Saves predictions for matches that haven't kicked off.", predictBtn),
        job("2. Grade", "Scores finished matches against the 90-minute result.", gradeBtn),
      ]),
      redoCard,
      el("div", { class: "card" }, [
        el("h2", { text: "Public accuracy figure" }),
        el("p", { class: "sub", text: r.publishReady ? `Enough matches graded (${r.publishNeeds}+). The app can show a real accuracy figure.` : `${h.n || 0} of ${r.publishNeeds} graded matches needed before the app shows an accuracy figure. Until then it only shows the count.` }),
      ]),
    ]],
    ["matches", "Matches", [predictedMatchesCard()]],
    ["accuracy", "Accuracy", [
      group("Match result and goals", `Based on ${h.n || 0} graded matches.`, el("div", { class: "grid three" }, [
        stat(pc(h.winnerAccuracy), "Winner picked right"),
        stat(pc(h.overUnderAccuracy), "Over/under 2.5 right"),
        stat(pc(h.bttsAccuracy), "Both teams score right"),
        stat(dec(h.brier), "Brier score (0.667 = guessing)"),
        stat(dec(h.logLoss), "Log loss (1.099 = guessing)"),
      ])),
      group("Exact scores", "How often the real score was among our likeliest.", el("div", { class: "grid three" }, [
        stat(pc(h.exactScore), "Exact score"), stat(pc(h.top3Score), "In top 3"), stat(pc(h.top5Score), "In top 5"),
      ])),
      group("Half time", "Measured from matches graded since half-time scores started being kept.", el("div", { class: "grid wide" }, [halfCard(r.halves), calTable("Half-time result", r.halves?.calibration || [])])),
      group("Calibration", "When we give a chance, does it happen that often?", el("div", { class: "grid wide" }, [calTable("Match result", r.calibration?.outcome || []), calTable("Over 2.5 goals", r.calibration?.over25 || []), calTable("Both teams score", r.calibration?.btts || [])])),
      group("Comparisons", "Against other model versions and the bookmakers.", ...(r.modelCompare || []).map((m) => modelCard(r.model, m)), versus("the bookmaker market", r.versus?.market)),
      latestGraded,
    ]],
  ];
  const panels = SECTIONS.map(([, , items]) => el("div", { class: "stack" }, items));
  const show = (id) => {
    predictionSection = id;
    SECTIONS.forEach(([key], i) => { panels[i].hidden = key !== id; tabs[i].setAttribute("aria-pressed", String(key === id)); });
  };
  const tabs = SECTIONS.map(([id, label]) => el("button", { class: "pill", type: "button", text: label, onClick: () => show(id) }));
  show(predictionSection);

  main.replaceChildren(
    ...header("Predictions", `Server-side tracking of model ${r.model}: recorded before kick-off, graded on the 90-minute result.`),
    el("div", { class: "filters section-tabs", role: "group", "aria-label": "Prediction sections" }, tabs),
    ...panels
  );
}

// The matches the server has predicted: what we said, and (once played) how it turned out.
function predictedMatchesCard() {
  const st = { status: "upcoming", q: "", page: 1, day: null };
  const FILTERS = [["upcoming", "Upcoming"], ["pending", "Waiting"], ["graded", "Graded"], ["all", "All"]];
  const body = el("div", { class: "tablewrap-inner" });
  const pager = el("div", { class: "row" });
  const pills = FILTERS.map(([id, label]) => el("button", { class: "pill", type: "button", "aria-pressed": String(id === st.status), text: label, onClick: () => { st.status = id; st.page = 1; pills.forEach((p, i) => p.setAttribute("aria-pressed", String(FILTERS[i][0] === id))); load(); } }));
  const search = el("input", { type: "search", placeholder: "Search a team or league…", "aria-label": "Search predicted matches" });
  let typing;
  search.addEventListener("input", () => { clearTimeout(typing); typing = setTimeout(() => { st.q = search.value; st.page = 1; load(); }, 300); });
  const pickText = (m) => (m.pick === "home" ? m.home : m.pick === "away" ? m.away : m.pick === "draw" ? "Draw" : "–");
  const EMPTY = { upcoming: "No upcoming predictions. Run “Record predictions now” to add them.", pending: "No matches are waiting for a result.", graded: "Nothing graded yet.", all: "No predictions recorded yet." };
  // Rows under one heading per day, so each row only needs its time.
  const byDay = (matches, row) => {
    let last = "";
    return matches.flatMap((m) => {
      const day = new Date(m.kickoff).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
      const head = day === last ? [] : [el("tr", { class: "day-row" }, [el("td", { colspan: "8", text: day })])];
      last = day;
      return [...head, row(m)];
    });
  };
  const conf = (c) => el("span", { class: "chip " + (c === "high" ? "ok" : c === "low" ? "" : "warn"), text: c || "–" });

  const dateBtn = el("button", { class: "btn date-pick", type: "button", "aria-haspopup": "dialog", onClick: () => pickDay(st.day, setDay) });
  const clearBtn = el("button", { class: "btn date-clear", type: "button", "aria-label": "Show any date", text: "\u00d7", onClick: () => setDay(null) });
  const stepDay = (by) => { const d = st.day || new Date(); setDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() + by)); };
  const dateBar = el("div", { class: "date-bar" }, [
    el("button", { class: "btn", type: "button", "aria-label": "Previous day", text: "\u2039", onClick: () => stepDay(-1) }),
    dateBtn, clearBtn,
    el("button", { class: "btn", type: "button", "aria-label": "Next day", text: "\u203a", onClick: () => stepDay(1) }),
  ]);
  const showDate = () => {
    dateBtn.textContent = st.day ? st.day.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : "Any date";
    clearBtn.hidden = !st.day;
  };
  const press = () => pills.forEach((p, i) => p.setAttribute("aria-pressed", String(FILTERS[i][0] === st.status)));
  // Picking a day shows everything on it, so a past day isn't hidden behind "Upcoming".
  function setDay(day) {
    if (day && !st.day) st.status = "all";
    st.day = day; st.page = 1; press(); showDate(); load();
  }
  showDate();

  let latest = 0;
  async function load() {
    const mine = ++latest;
    body.replaceChildren(el("div", { class: "empty", text: "Loading…" }));
    try {
      const data = await api("predictions_list", { status: st.status, q: st.q, page: st.page, ...(st.day ? { from: st.day.toISOString(), to: new Date(st.day.getFullYear(), st.day.getMonth(), st.day.getDate() + 1).toISOString() } : {}) });
      if (mine !== latest) return;
      body.replaceChildren(data.matches.length ? el("div", { class: "tablewrap" }, [stackTable(el("table", {}, [
        el("thead", {}, [el("tr", {}, ["Kick-off", "Match", "Our pick", "Home / Draw / Away", "Likely score", "Goals O2.5 / BTTS", "Confidence", "Result"].map((h) => el("th", { text: h })))]),
        el("tbody", {}, byDay(data.matches, (m) => el("tr", {}, [
          el("td", { title: `Predicted ${when(m.madeAt)}`, text: new Date(m.kickoff).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }) }),
          el("td", {}, [el("strong", { text: `${m.home} v ${m.away}` }), el("small", { class: "block muted", text: m.league || "" })]),
          el("td", { text: m.pick ? `${pickText(m)}${m.probs?.[m.pick] != null ? ` (${m.probs[m.pick]}%)` : ""}` : "–" }),
          el("td", { class: "mono", text: m.probs ? `${m.probs.home}% / ${m.probs.draw}% / ${m.probs.away}%` : "–" }),
          el("td", { class: "mono", text: m.score ? `${m.score.home}-${m.score.away}` : "–" }),
          el("td", { class: "mono", text: m.over25 != null ? `${Math.round(m.over25)}% / ${Math.round(m.btts)}%` : "–" }),
          el("td", {}, [conf(m.confidence)]),
          el("td", {}, [m.status === "graded"
            ? el("span", { class: "chip " + (m.correct ? "ok" : "bad"), text: `${m.result} ${m.correct ? "✓" : "✗"}` })
            : m.status === "void" ? el("span", { class: "chip", text: "Voided" }) : el("span", { class: "chip", text: "Waiting" })]),
        ]))),
      ]))]) : el("div", { class: "empty", text: st.q ? "No predicted match fits that search." : st.day ? "No matches for this date and filter." : EMPTY[st.status] }));
      pager.hidden = data.page <= 1 && !data.hasMore; // one page needs no paging buttons
      pager.replaceChildren(
        el("button", { class: "btn small", type: "button", text: "Previous", disabled: st.page <= 1, onClick: () => { st.page--; load(); } }),
        el("span", { class: "sub", text: `Page ${data.page}${data.hasMore ? "" : " (last)"}` }),
        el("button", { class: "btn small", type: "button", text: "Next", disabled: !data.hasMore, onClick: () => { st.page++; load(); } })
      );
    } catch (err) { if (mine !== latest) return; body.replaceChildren(el("div", { class: "error", role: "alert", text: err.message })); pager.replaceChildren(); }
  }
  load();
  return el("div", { class: "card predicted" }, [
    el("div", { class: "card-head" }, [el("h2", { text: "Predicted matches" })]),
    el("p", { class: "sub", text: "Every match the server has predicted, with the pick, the probabilities and, once played, the real score." }),
    el("div", { class: "segments", role: "group", "aria-label": "Show" }, pills), dateBar, el("div", { class: "filters" }, [search]), body, pager,
  ]);
}

// ---------------------------------------------------------------- boot
// ---------------------------------------------------------------- shared pieces
const SVG_NS = "http://www.w3.org/2000/svg";
// Small line icons (24x24 grid). Several shapes in one icon are separated by "|".
const ICONS = {
  home: "M3 11l9-8 9 8|M5 10v10h14V10",
  chart: "M4 20V10|M10 20V4|M16 20v-7|M22 20H2",
  pulse: "M3 12h4l3-8 4 16 3-8h4",
  alert: "M12 3l10 18H2z|M12 10v5|M12 18h.01",
  mail: "M4 5h16v14H4z|M4 6l8 7 8-7",
  users: "M16 20v-1a4 4 0 00-4-4H7a4 4 0 00-4 4v1|M9.5 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7|M21 20v-1a4 4 0 00-3-3.9|M16 4.2a3.5 3.5 0 010 6.6",
  bell: "M6 16v-5a6 6 0 1112 0v5l2 2H4z|M10 20a2 2 0 004 0",
  sliders: "M4 6h10|M18 6h2|M4 12h4|M12 12h8|M4 18h12|M14 4v4|M8 10v4|M16 16v4",
  target: "M12 21a9 9 0 100-18 9 9 0 000 18|M12 16a4 4 0 100-8 4 4 0 000 8",
  layout: "M4 4h16v16H4z|M4 10h16|M10 10v10",
  search: "M11 18a7 7 0 100-14 7 7 0 000 14|M21 21l-5-5",
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z",
  list: "M8 6h13|M8 12h13|M8 18h13|M3 6h.01|M3 12h.01|M3 18h.01",
  refresh: "M20 11a8 8 0 00-14.5-4M4 4v4h4|M4 13a8 8 0 0014.5 4M20 20v-4h-4",
  download: "M12 4v11|M7 11l5 5 5-5|M5 20h14",
  chevron: "M9 6l6 6-6 6",
  chevdown: "M6 9l6 6 6-6",
  panel: "M4 5h16v14H4z|M9 5v14",
  keyboard: "M3 6h18v12H3z|M7 10h.01|M11 10h.01|M15 10h.01|M7 14h10",
  more: "M5 12h.01|M12 12h.01|M19 12h.01",
  logout: "M9 4H5v16h4|M16 8l4 4-4 4|M20 12H9",
};
function icon(name) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("class", "ico"); svg.setAttribute("aria-hidden", "true");
  for (const d of (ICONS[name] || "").split("|")) { const path = document.createElementNS(SVG_NS, "path"); path.setAttribute("d", d); svg.append(path); }
  return svg;
}

// A tiny trend line for a card (values oldest to newest).
function sparkline(values) {
  const w = 120, h = 36, max = Math.max(1, ...values), step = values.length > 1 ? w / (values.length - 1) : w;
  const pts = values.map((v, i) => `${(i * step).toFixed(1)},${(h - 3 - (v / max) * (h - 8)).toFixed(1)}`);
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${w} ${h}`); svg.setAttribute("preserveAspectRatio", "none"); svg.setAttribute("class", "spark"); svg.setAttribute("aria-hidden", "true");
  const area = document.createElementNS(SVG_NS, "path"); area.setAttribute("class", "spark-area"); area.setAttribute("d", `M0,${h} L${pts.join(" L")} L${w},${h} Z`);
  const line = document.createElementNS(SVG_NS, "polyline"); line.setAttribute("class", "spark-line"); line.setAttribute("points", pts.join(" "));
  svg.append(area, line);
  return svg;
}

// A headline number with an optional trend line.
function kpi(label, value, sub, trend) {
  return el("div", { class: "card kpi" }, [
    el("div", { class: "kpi-top" }, [el("span", { class: "lbl", text: label })]),
    el("div", { class: "num", text: value }),
    sub ? el("div", { class: "kpi-sub", text: sub }) : null,
    trend && trend.length > 1 ? sparkline(trend) : null,
  ]);
}

// Horizontal bars: [{ label, value }], each as a share of the total (or of `of`).
function hbars(items, of) {
  const total = Math.max(1, of ?? items.reduce((t, i) => t + i.value, 0));
  if (!items.length) return el("p", { class: "sub", text: "Nothing to show yet." });
  return el("div", { class: "hbars" }, items.map((i) => {
    const bar = el("div", { class: "bar" }, [el("span")]);
    bar.firstChild.style.width = Math.round(Math.min(100, (i.value / total) * 100)) + "%";
    return el("div", { class: "hbar" }, [el("span", { class: "hbar-label", text: i.label }), bar, el("span", { class: "hbar-val", text: String(i.value) })]);
  }));
}

const skeleton = () => el("div", { class: "stack", "aria-busy": "true", "aria-label": "Loading" }, [
  el("div", { class: "skel skel-title" }),
  el("div", { class: "grid" }, [1, 2, 3, 4].map(() => el("div", { class: "card skel skel-card" }))),
  el("div", { class: "card skel skel-block" }),
]);

// A CSV that opens cleanly in a spreadsheet, and can't run a formula when opened there.
const csvCell = (v) => {
  let t = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;
  return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
};
function downloadCsv(name, rows) {
  const blob = new Blob(["\ufeff" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = el("a", { href: url, download: name });
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// Search and jump (Ctrl/Cmd + K): sections, a user lookup, and sign out.
function openPalette() {
  if (!session.token || document.querySelector("dialog.palette")) return;
  const input = el("input", { type: "search", placeholder: "Jump to a section, or type an email to find a user…", "aria-label": "Search and jump", autocomplete: "off" });
  const list = el("div", { class: "palette-list", role: "listbox" });
  const dlg = el("dialog", { class: "palette", "aria-label": "Search and jump" }, [input, list]);
  let items = [], sel = 0;
  const go = (it) => { dlg.close(); it.run(); };
  const build = () => {
    const raw = input.value.trim(), t = raw.toLowerCase();
    items = [];
    for (const [id, label, ic] of NAV.flatMap(([, i]) => i)) if (!t || label.toLowerCase().includes(t) || id.includes(t)) items.push({ label: "Go to " + label, ic, run: () => { location.hash = "#/" + id; } });
    if (raw) items.push({ label: `Find users matching “${raw}”`, ic: "users", run: () => { const next = "#/users?q=" + encodeURIComponent(raw); if (location.hash === next) route(); else location.hash = next; } });
    if (!t || "theme dark light".includes(t)) items.push({ label: "Switch theme (auto, light, dark)", ic: "panel", run: () => { const order = ["auto", "light", "dark"]; prefs.set("theme", order[(order.indexOf(prefs.get("theme", "auto")) + 1) % 3]); applyAppearance(); toast("Theme: " + prefs.get("theme", "auto")); } });
    if (!t || "keyboard shortcuts help".includes(t)) items.push({ label: "Keyboard shortcuts", ic: "keyboard", run: () => openShortcuts() });
    if (!t || "sign out".includes(t)) items.push({ label: "Sign out", ic: "shield", run: () => logout() });
    sel = Math.max(0, Math.min(sel, items.length - 1));
    list.replaceChildren(...(items.length ? items.map((it, i) => el("button", { class: "palette-item", type: "button", role: "option", "aria-selected": String(i === sel), onClick: () => go(it) }, [icon(it.ic), el("span", { text: it.label })])) : [el("p", { class: "empty", text: "Nothing matches." })]));
  };
  input.addEventListener("input", () => { sel = 0; build(); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" && items.length) { e.preventDefault(); sel = (sel + 1) % items.length; build(); }
    else if (e.key === "ArrowUp" && items.length) { e.preventDefault(); sel = (sel - 1 + items.length) % items.length; build(); }
    else if (e.key === "Enter" && items[sel]) { e.preventDefault(); go(items[sel]); }
  });
  dlg.addEventListener("close", () => dlg.remove());
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  document.body.append(dlg);
  build(); dlg.showModal(); input.focus();
}
document.addEventListener("keydown", (e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openPalette(); } });

// Phone: everything that doesn't fit in the bottom bar, plus appearance and sign out.
function openMore() {
  if (document.querySelector("dialog.sheet")) return;
  const dlg = el("dialog", { class: "sheet", "aria-label": "All sections" }, [
    ...NAV.map(([group, items]) => el("div", { class: "sheet-group" }, [
      el("h3", { text: group }),
      el("div", { class: "sheet-list" }, items.map(([id, label, ic]) => el("button", { class: "palette-item", type: "button", "aria-current": id === view ? "page" : null, onClick: () => { dlg.close(); location.hash = "#/" + id; } }, [icon(ic), el("span", { text: label })]))),
    ])),
    appearanceControls(),
    el("div", { class: "row" }, [el("button", { class: "btn", type: "button", onClick: () => { dlg.close(); logout(); } }, [icon("logout"), "Sign out"]), el("span", { class: "spacer" }), el("button", { class: "btn", type: "button", text: "Close", onClick: () => dlg.close() })]),
  ]);
  dlg.addEventListener("close", () => dlg.remove());
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  document.body.append(dlg); dlg.showModal();
}

function openShortcuts() {
  if (document.querySelector("dialog.shortcuts")) return;
  const row = (keys, text) => el("div", { class: "kbd-row" }, [el("span", { text }), el("span", { class: "kbd-keys" }, keys.map((k) => el("kbd", { text: k })))]);
  const dlg = el("dialog", { class: "shortcuts", "aria-label": "Keyboard shortcuts" }, [
    el("h3", { text: "Keyboard shortcuts" }),
    el("div", { class: "kbd-list" }, [
      row([isMac() ? "⌘K" : "Ctrl K"], "Search and jump"), row(["/"], "Search and jump"), row(["["], "Collapse or expand the sidebar"), row(["?"], "Show this list"),
      ...ALL_NAV.map(([, label, , key]) => row(["G", key.toUpperCase()], "Go to " + label)),
    ]),
    el("div", { class: "row" }, [el("span", { class: "spacer" }), el("button", { class: "btn primary", type: "button", text: "Done", onClick: () => dlg.close() })]),
  ]);
  dlg.addEventListener("close", () => dlg.remove());
  document.body.append(dlg); dlg.showModal();
}

// "G" then a letter jumps to a section; ignored while typing or while a dialog is open.
let goPending = 0;
document.addEventListener("keydown", (e) => {
  if (!session.token || !$(".shell") || e.metaKey || e.ctrlKey || e.altKey) return;
  const t = e.target;
  if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
  if (document.querySelector("dialog[open]")) return;
  const k = e.key.toLowerCase();
  if (goPending && Date.now() - goPending < 1200) {
    goPending = 0;
    const hit = ALL_NAV.find(([, , , key]) => key === k);
    if (hit) { e.preventDefault(); location.hash = "#/" + hit[0]; }
    return;
  }
  if (k === "g") goPending = Date.now();
  else if (k === "?") { e.preventDefault(); openShortcuts(); }
  else if (k === "/") { e.preventDefault(); openPalette(); }
  else if (k === "[") toggleRail();
});

// ---------------------------------------------------------------- insights
async function viewInsights(main) {
  const r = await api("insights");
  let range = 30;
  const body = el("div", { class: "stack" });
  const unavailable = (title) => el("div", { class: "card" }, [el("h2", { text: title }), el("p", { class: "sub", text: "Not available yet. The data for this part can't be read right now." })]);
  const ranges = [[7, "7 days"], [30, "30 days"]];
  const pills = ranges.map(([n, label]) => el("button", { class: "pill", type: "button", "aria-pressed": String(n === range), text: label, onClick: () => { range = n; pills.forEach((p, i) => p.setAttribute("aria-pressed", String(ranges[i][0] === n))); draw(); } }));

  function draw() {
    const u = r.users, m = r.messages, pr = r.predictions, ps = r.push;
    const share = (n, of) => (of ? Math.round((n / of) * 100) + "%" : "–");
    const parts = [];
    parts.push(u ? el("div", { class: "grid six" }, [
      kpi("Total accounts", String(u.total), u.capped ? "First 5,000 accounts" : "Everyone who signed up", u.signups.map((d) => d.signups)),
      kpi(`New in ${range} days`, String(range === 7 ? u.new7 : u.new30), range === 7 ? `${u.new30} in 30 days` : `${u.new7} in the last 7`),
      kpi("Active in 7 days", String(u.active7), `${share(u.active7, u.total)} of accounts, ${u.active1} today`),
      kpi("Active in 30 days", String(u.active30), `${share(u.active30, u.total)} of accounts`),
      kpi("Premium", String(u.premium), `${share(u.premium, u.total)} of accounts, ${u.coins} coins held`),
    ]) : unavailable("Audience"));
    if (u) parts.push(barChart({ title: `New accounts per day, last ${range} days`, days: u.signups.slice(-range), stacks: [{ label: "New accounts", key: "signups", tone: "tone-a" }] }));
    if (u) parts.push(el("div", { class: "grid wide" }, [
      el("div", { class: "card" }, [el("h2", { text: "When people were last seen" }), hbars([
        { label: "In the last 24 hours", value: u.lastSeen.today }, { label: "2 to 7 days ago", value: u.lastSeen.week }, { label: "8 to 30 days ago", value: u.lastSeen.month },
        { label: "More than 30 days ago", value: u.lastSeen.older }, { label: "Never signed in", value: u.lastSeen.never }], u.total)]),
      el("div", { class: "card" }, [el("h2", { text: "How people sign in" }), hbars(Object.entries(u.providers).sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value })), u.total),
        el("div", { class: "row" }, [el("span", { class: "chip " + (u.unconfirmed ? "warn" : ""), text: `${u.unconfirmed} unconfirmed` }), el("span", { class: "chip " + (u.banned ? "bad" : ""), text: `${u.banned} banned` })])]),
    ]));
    parts.push(m ? barChart({ title: `Messages received per day, last ${range} days`, days: m.perDay.slice(-range), stacks: [{ label: "Messages", key: "messages", tone: "tone-b" }] }) : unavailable("Messages"));
    if (m) parts.push(el("div", { class: "grid wide" }, [
      el("div", { class: "card" }, [el("h2", { text: "Feedback, last 30 days" }),
        el("div", { class: "row" }, [el("span", { class: "chip " + (m.status.new ? "warn" : ""), text: `${m.status.new} new` }), el("span", { class: "chip", text: `${m.status.read} read` }), el("span", { class: "chip ok", text: `${m.status.resolved} resolved` })]),
        el("p", { class: "sub", text: m.avgRating == null ? "No star ratings yet." : `Average rating ${m.avgRating} of 5, from ${m.rated} rating${m.rated === 1 ? "" : "s"}.` }),
        hbars(Object.entries(m.kinds).sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value })), m.total)]),
      el("div", { class: "card" }, [el("h2", { text: "Alert devices" }), ps ? hbars([
        { label: "Goal alerts", value: ps.goals }, { label: "Kick-off alerts", value: ps.kickoff }, { label: "Signed-in users", value: ps.signedIn }, { label: "Failing to receive", value: ps.failing }], ps.devices)
        : el("p", { class: "sub", text: "Not available yet." }),
        ps && !ps.configured ? el("p", { class: "sub", text: "Alerts are switched off for this site, so nothing is being sent." }) : null]),
    ]));
    parts.push(pr ? barChart({ title: "Matches with a prediction, next 7 days", days: pr.upcoming, stacks: [{ label: "Predictions recorded", key: "predictions", tone: "tone-c" }], hint: "Fills up as the daily run reaches each day. Matches not yet reached are picked up by the next run." }) : unavailable("Predictions"));
    if (pr) parts.push(el("div", { class: "grid wide" }, [
      el("div", { class: "card" }, [el("h2", { text: "Prediction pipeline" }), hbars([{ label: "Waiting for the result", value: pr.status.pending }, { label: "Graded", value: pr.status.graded }, { label: "Voided", value: pr.status.void }]), el("p", { class: "sub", text: `Model ${pr.model}. Accuracy is on the Predictions page.` })]),
      el("div", { class: "card" }, [el("h2", { text: "Busiest leagues ahead" }), hbars(pr.topLeagues.map((l) => ({ label: l.league, value: l.count })))]),
    ]));
    body.replaceChildren(...parts);
  }
  main.replaceChildren(...header("Insights", "Who is using Scoutwave, what they say, and how predictions and alerts are doing.", [...pills, refreshButton()]), body);
  draw();
}

window.addEventListener("hashchange", () => { if (session.token) route(); });
(async function start() {
  if (session.token && session.expires > Date.now()) {
    try { await api("me"); renderShell(); return; } catch { /* fall through to login */ }
  }
  session.clear();
  // An empty login is a harmless probe: 400 when the area is configured, 503 when it is not.
  try { await api("login", {}); } catch (err) { const off = err.code === "NOT_CONFIGURED"; renderLogin(off ? err.message : "", off); return; }
  renderLogin();
})();
