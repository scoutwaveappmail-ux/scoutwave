// Runs inside the sandboxed ad frame (/ads/frame.html), never in the app itself.
// Adsterra's tags are written for an inline <script> that sets window.atOptions and then loads
// https://czernik.org/22/<key>. That is the same thing done here, with the key taken from ?k= and
// checked against the units below, so the frame cannot be pointed at anything else.
// Keep this list in step with src/ads.js (tests/ads.test.mjs checks that they match).
(function () {
  var UNITS = {
    "fe6a843a62111ad4fc7829c5589cffd1": [320, 50],
    "12408bf6d2be80a6abc1d7bc687bc1eb": [468, 60],
    "e8f045f3e9b1cc2f921cbc805683b334": [728, 90],
    "f4094d4ac31a22ab3b7a8de2b50fd359": [300, 250],
    "ae2a12eea7f080f1540d7256caf95e84": [160, 300],
    "c23fb4a4c5bc10f0561ef24315dce700": [160, 600]
  };
  var key = new URLSearchParams(location.search).get("k") || "";
  if (!Object.prototype.hasOwnProperty.call(UNITS, key)) return;
  var size = UNITS[key];
  // Tells the app this really is the ad frame, not a host's error page.
  window.parent.postMessage("scoutwave-ad-ready", "*");
  document.documentElement.style.cssText = "margin:0;padding:0;background:transparent;overflow:hidden";
  document.body.style.cssText = "margin:0;padding:0;background:transparent;overflow:hidden;display:flex;justify-content:center";
  // The sandbox gives this frame no storage, and merely touching localStorage then throws, which can stop an ad
  // script before it draws. Give it a stand-in that lasts only as long as the frame.
  ["localStorage", "sessionStorage"].forEach(function (name) {
    try { window[name].getItem("k"); return; } catch (e) { /* blocked */ }
    var data = new Map();
    Object.defineProperty(window, name, { configurable: true, value: {
      getItem: function (k) { return data.has(String(k)) ? data.get(String(k)) : null; },
      setItem: function (k, v) { data.set(String(k), String(v)); },
      removeItem: function (k) { data.delete(String(k)); },
      clear: function () { data.clear(); },
      key: function (i) { return Array.from(data.keys())[i] || null; },
      get length() { return data.size; }
    } });
  });
  try { void document.cookie; } catch (e) {
    Object.defineProperty(document, "cookie", { configurable: true, get: function () { return ""; }, set: function () {} });
  }
  window.atOptions = { key: key, format: "iframe", height: size[1], width: size[0], params: {} };
  var s = document.createElement("script");
  s.setAttribute("data-cfasync", "false");
  s.async = true;
  // Blocked or unreachable ad script: tell the app, so it can close the empty box.
  s.onerror = function () { window.parent.postMessage("scoutwave-ad-failed", "*"); };
  s.src = "https://czernik.org/22/" + key;
  document.body.appendChild(s);
  // Still nothing drawn after a while (no ad to show, or it was blocked): ask the app to close the space.
  window.setTimeout(function () {
    if (!document.body.querySelector("iframe, img, a, video, canvas, ins")) window.parent.postMessage("scoutwave-ad-failed", "*");
  }, 8000);
})();
