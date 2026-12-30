// Offline cache: the app shell loads even with a weak signal. Bump VERSION on every release.
const VERSION = "torihiki-v121";
const SHELL = ["./", "index.html", "manifest.webmanifest", "config.js", "cloud.js", "push.js", "waybill.js", "orders.js", "workers.js", "icons/logo-192.png", "icons/logo-512.png", "icons/logo-180.png", "icons/logo-maskable-512.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
// Network first (so updates show up), fall back to cache when offline.
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== self.location.origin) return; // never cache Google sign-in or sheet data
  // cache:"no-cache" asks GitHub Pages every time, so a new release shows on the next open (not 10 minutes later)
  e.respondWith(fetch(e.request.url, { cache: "no-cache", credentials: "same-origin" }).then(r => { const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request).then(m => m || caches.match("index.html"))));
});
// お知らせ: show the notification and put a number on the home-screen icon
self.addEventListener("push", e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data ? e.data.text() : "" }; }
  const jobs = [self.registration.showNotification(d.title || "東洋ビジネス", { body: d.body || "新しいお知らせがあります", icon: "icons/logo-192.png", tag: d.tag || "torihiki", renotify: !!d.tag, data: { url: d.tag === "route" ? "./#route" : "./" } })];
  if (self.navigator && self.navigator.setAppBadge) jobs.push(self.navigator.setAppBadge(d.badge || 1).catch(() => {}));
  e.waitUntil(Promise.all(jobs));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "./";
  // 周回のお知らせ: open the app on the route that came (not on the main screen)
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(cs => { for (const c of cs) if ("focus" in c) { if (url.includes("#route")) c.postMessage({ open: "route" }); return c.focus(); } return self.clients.openWindow(url); }));
});
