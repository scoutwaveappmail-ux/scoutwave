// Set html[data-theme] before first paint, straight from localStorage,
// so there is never a flash of the wrong theme. src/theme.js (loaded
// with the app) takes over afterwards for live updates.
(function () {
  try {
    var raw = localStorage.getItem("scoutwave.app.state.v2");
    var pref = "system";
    if (raw) {
      var saved = JSON.parse(raw);
      if (saved && (saved.theme === "light" || saved.theme === "dark" || saved.theme === "system")) pref = saved.theme;
    }
    var dark = pref === "dark" || (pref === "system" && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    // An advanced theme that this phone already owns (Water needs Premium, the rest were bought with coins): switch it on
    // before first paint so the page doesn't flash plain and then change. src/themeFxData.js stays the authority and
    // corrects this at once if the entitlement or the admin kill switch says otherwise.
    var fx = saved && saved.fxTheme;
    var fxOn = (fx === "water" && saved.isVip === true) || ((fx === "fire" || fx === "ice" || fx === "bubbles") && Array.isArray(saved.unlockedThemes) && saved.unlockedThemes.indexOf(fx) !== -1);
    if (fxOn) document.documentElement.dataset.fx = fx;
    document.documentElement.dataset.themePref = pref;
    // Lighter mode for low-end phones, decided before first paint (same rules as src/perf.js).
    var nav = navigator, mem = nav.deviceMemory, conn = nav.connection || {};
    var mode = saved && saved.perfMode || "auto";
    var low = mode === "on" || (mode !== "off" && ((typeof mem === "number" && mem <= 2) || (mem == null && nav.hardwareConcurrency <= 4 && /Android/i.test(nav.userAgent)) || conn.saveData === true || conn.effectiveType === "2g" || conn.effectiveType === "slow-2g"));
    if (low) document.documentElement.dataset.lowend = (typeof mem === "number" && mem <= 1 && mode !== "off") ? "2" : "1"; // 2 = 1 GB phones (see src/perf.js)
  } catch (e) {
    document.documentElement.dataset.theme = "light";
  }
})();
