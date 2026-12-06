// Scoutwave service worker: makes the app installable and fast on repeat visits.
//   - code (JS / CSS / manifest): stale-while-revalidate. Served instantly from
//     the cache and refreshed in the background, so the next visit has the new
//     version. (index.html is always checked first, see below.)
//   - HTML navigations: network first, but if the network is slower than
//     NAV_TIMEOUT_MS the cached shell is used so the app never waits on a bad
//     connection. A fresh copy is saved either way.
//   - images / fonts: cache first.
//   - API and auth traffic is never cached here (the app caches API data itself).
// Bump CACHE to drop every previously cached file.
const CACHE = "scoutwave-shell-v35";
const NAV_TIMEOUT_MS = 2500;
const SHELL = ["/", "/index.html", "/manifest.webmanifest", "/icons/icon-192.png"];
// Saved fresh at install (straight from the server, never from the browser's own cache) so the font, and the
// stylesheets that declare it, always come from the same release. A failure here never blocks the install.
const WARM = ["/src/assets/fonts/inter-latin-var.woff2", "/src/styles/boot.css", "/src/styles/theme.css"];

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

  if (sameOrigin && /\.(js|css|webmanifest)$/i.test(url.pathname)) {
    event.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const hit = await cache.match(request);
        const refresh = fetch(request, { cache: "no-cache" }).then((response) => save(request, response));
        if (hit) { event.waitUntil(refresh.catch(() => {})); return hit; }
        return refresh;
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

// ---------------------------------------------------------------------------
// Push alerts (goals, kick-offs, half-time, full-time) sent by the server.
// The payload is { title, body, tag, url }. If Scoutwave is open and in view the app
// already shows its own banner, so nothing extra is shown then.
// ---------------------------------------------------------------------------
self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {}; }
  const title = typeof data.title === "string" && data.title ? data.title.slice(0, 80) : "Scoutwave";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      // Match alerts are skipped while the app is open (it shows its own banner); an announcement from the team is always shown.
      if (data.type !== "announce" && windows.some((w) => w.visibilityState === "visible")) return undefined;
      return self.registration.showNotification(title, {
        body: typeof data.body === "string" ? data.body.slice(0, 160) : "",
        tag: typeof data.tag === "string" ? data.tag.slice(0, 64) : undefined,
        icon: "/icons/icon-192.png",
        badge: "/icons/icon-192.png",
        data: { url: typeof data.url === "string" && data.url.startsWith("/") && !data.url.startsWith("//") ? data.url : "/" },
      });
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => new URL(w.url).origin === self.location.origin);
      if (open) return open.focus().then((w) => (w && "navigate" in w ? w.navigate(target) : undefined));
      return self.clients.openWindow(target);
    })
  );
});
