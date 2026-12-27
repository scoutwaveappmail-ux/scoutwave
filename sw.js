// Scoutwave service worker: makes the app installable and fast on repeat visits.
//   - code (JS / CSS / manifest): stale-while-revalidate. Served instantly from
//     the cache and refreshed in the background, so the next visit has the new
//     version. (index.html is always checked first, see below.)
//   - HTML navigations: network first, but if the network is slower than
//     NAV_TIMEOUT_MS the cached shell is used so the app never waits on a bad
//     connection. A fresh copy is saved either way.
//   - images / fonts: cache first.
//   - API and auth traffic is never cached here (the app caches API data itself).
// CACHE is stamped by scripts/build-shell.mjs from the files' contents, so every change drops the old cache.
const CACHE = "scoutwave-shell-d3ec353b1a";
const NAV_TIMEOUT_MS = 2500;
const CODE_TIMEOUT_MS = 5000;
const SHELL = ["/", "/index.html", "/manifest.webmanifest", "/icons/icon-192.png"];
// Saved fresh at install (straight from the server, never from the browser's own cache) so the font, and the
// stylesheets that declare it, always come from the same release. A failure here never blocks the install.
const WARM = ["/src/assets/fonts/dmsans-latin-var.woff", "/src/styles/boot.css", "/src/styles/theme.css"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then(async (cache) => {
        await cache.addAll(SHELL);
        await Promise.all(WARM.map((url) => cache.add(new Request(url, { cache: "reload" })).catch(() => {})));
      })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
      // Push alerts were removed: give up any subscription this device still holds.
      .then(() => self.registration.pushManager?.getSubscription().then((sub) => sub?.unsubscribe()).catch(() => {}))
  );
});

const save = (request, response) => {
  if (response && response.ok) {
    const copy = response.clone();
    caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
  }
  return response;
};

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  const sameOrigin = url.origin === self.location.origin;
  const isFont = url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";
  if (!sameOrigin && !isFont) return; // Supabase, API-Football images, etc.
  if (sameOrigin && url.pathname.startsWith("/api/")) return;
  if (sameOrigin && url.pathname.startsWith("/ads/")) return; // the ad frame is always fetched fresh and never cached
  if (sameOrigin && url.pathname.startsWith("/mingt-t")) return; // the admin area is never cached or served from the app shell

  const isStaticAsset = isFont || /\.(png|jpg|jpeg|webp|svg|ico|woff2?)$/i.test(url.pathname);
  if (isStaticAsset) {
    event.respondWith(
      caches.match(request, { ignoreVary: true }).then((hit) =>
        hit ||
        fetch(request).then((response) => {
          if (response.status === 200 || response.type === "opaque") {
            const copy = response.clone();
            event.waitUntil(caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {}));
          }
          return response;
        })
      )
    );
    return;
  }

  // Code is network first, so a deploy shows up on the next load and old and new files are never mixed while online.
  // The saved copy is only for being offline, or a connection too slow to wait for.
  if (sameOrigin && /\.(js|css|webmanifest)$/i.test(url.pathname)) {
    const fresh = fetch(request, { cache: "no-cache" }).then((response) => save(request, response));
    event.waitUntil(fresh.then(() => {}, () => {}));
    event.respondWith(
      caches.match(request).then((hit) => {
        if (!hit) return fresh;
        const slow = new Promise((resolve) => setTimeout(resolve, CODE_TIMEOUT_MS, hit));
        return Promise.race([fresh.then((response) => (response.ok ? response : hit), () => hit), slow]);
      })
    );
    return;
  }

  // HTML navigations: network first, with a time limit.
  event.respondWith(
    new Promise((resolve) => {
      const fallback = () => caches.match(request).then((hit) => hit || (request.mode === "navigate" ? caches.match("/index.html") : Response.error()));
      let settled = false;
      const timer = setTimeout(() => { if (!settled) fallback().then((r) => { if (!settled) { settled = true; resolve(r); } }); }, NAV_TIMEOUT_MS);
      fetch(request)
        .then((response) => { if (!settled) { settled = true; clearTimeout(timer); resolve(save(request, response)); } else save(request, response); })
        .catch(() => { if (!settled) { settled = true; clearTimeout(timer); fallback().then(resolve); } });
    })
  );
});

