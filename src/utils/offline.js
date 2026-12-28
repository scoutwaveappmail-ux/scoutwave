// A small notice while the device has no connection, so failures don't look like the app is broken.
import { text } from "./h.js";

export function watchConnection() {
  let banner = null;
  const show = () => {
    if (banner) return;
    banner = text("div", { className: "offline-banner", role: "status" }, "You're offline. Some information may be out of date.");
    document.body.appendChild(banner);
  };
  window.addEventListener("offline", show);
  window.addEventListener("online", () => { banner?.remove(); banner = null; });
  if (navigator.onLine === false) show();
}
