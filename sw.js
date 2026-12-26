// Copyright © 2026 Betttech Global Ventures (BGV) Limited. All rights reserved. See LICENSE.
// Saves the app on the phone so it opens with no connection.
// Bump VERSION whenever app files change, so phones pick up the new copy.
//
// The app's files (SHELL) are saved and replaced as one set, so the page never runs with an app.js from one
// release and a cities.js from another. A phone gets a new set in two ways:
//   1. VERSION changes: the new worker saves a whole fresh set, takes over, and the page hears `controllerchange`.
//   2. cities.js on the website differs from the saved one (checked each time the app opens): the whole set is
//      fetched again, and the page is sent the message { type: "bule-updated" }.
// Either way update.js decides what the page does: reload if nothing is typed, else offer "Tap to refresh".
// Only one of the two acts for any one release. A release that changes prices changes VERSION too, and the
// new worker is about to replace the whole set, so this worker leaves it alone (see newReleaseComing).
// Otherwise the phone would download the app twice and the page would reload twice.
const VERSION = "bule-v50";
const SHELL = [
  "./",
  "index.html",
  "safe.js",
  "tags.js",
  "app.css",
  "config.js",
  "cities.js",
  "first.js",
  "account.js",
  "sync.js",
  "trips.js",
  "shared.js",
  "verdict.js",
  "update.js",
  "app.js",
  "scout.html",
  "scout.js",
  "manifest.webmanifest",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png",
  "icons/apple-touch-icon.png",
  "fonts/recursive-latin.woff2",
];
// Lettering only some cities' phrases need (Istanbul, Hanoi, Beijing). Saved when it can be, and never a
// reason for the app itself to fail to save.
const EXTRAS = [
  "fonts/recursive-latin-ext.woff2",
  "fonts/recursive-vietnamese.woff2",
];

// Straight from the website, never the browser's own short-term copy, which can be ten minutes old.
const fresh = (file) => new Request(file, { cache: "reload" });
// Where each app file lives, like "/app.js", so a request can be recognised as part of the set.
const SET_PATHS = SHELL.map((file) => new URL(file, self.registration.scope).pathname);

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(VERSION)
      // addAll saves every file or none, so a weak signal can't leave half a release on the phone.
      .then((c) => c.addAll(SHELL.map(fresh)).then(() => c.addAll(EXTRAS).catch(() => {})))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      // Everything but this release goes, including "bule-fonts" from when the lettering came from Google.
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === "navigate") {
    const page = appPage(url.pathname, new URL(self.registration.scope).pathname);

    // Any page that isn't the app (prices/, terms/, privacy/ and whatever comes later) is its own page: get
    // the latest from the network, and fall back to the copy saved last time when there's no signal. A page
    // never opened before shows the browser's offline page. It must never be answered with the app, whose
    // relative paths don't work there, and must never be saved in the app's place.
    if (!page) {
      e.respondWith(
        fetch(req)
          .then((res) => {
            if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
            return res;
          })
          .catch((err) => caches.match(req, { ignoreSearch: true }).then((hit) => hit || Promise.reject(err)))
      );
      return;
    }

    // Opening the app: answer from the saved set, so it starts instantly with no signal and its files match.
    // Then look, in the background, for newer prices. `page` is only ever the page that was asked for.
    e.respondWith(fromSet(page, req));
    e.waitUntil(checkForNewPrices().catch(() => {}));
    return;
  }

  if (SET_PATHS.includes(url.pathname)) { e.respondWith(fromSet(req, req)); return; }
  e.respondWith(staleWhileRevalidate(req, VERSION));
});

// Which saved app page answers an address, or null when the address isn't the app.
// Only the site's front door (the scope root or index.html) is the price checker, and scout.html is the
// scout form. `scope` is the folder the app lives in, "/" on bule.life.
function appPage(pathname, scope) {
  if (pathname === scope || pathname === scope + "index.html") return "index.html";
  if (pathname === scope + "scout.html") return "scout.html";
  return null;
}

// One of the app's own files: the saved copy, untouched until the whole set is replaced. Only when it's
// missing (storage was cleared, say) does it come from the network, and that copy is kept.
function fromSet(key, req) {
  return caches.open(VERSION).then((c) =>
    c.match(key, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) c.put(key, res.clone());
      return res;
    }))
  );
}

// True when the two copies of cities.js differ. Kept apart so tools/test_sw.js can test it.
function pricesChanged(savedText, liveText) {
  return typeof liveText === "string" && liveText.length > 0 && savedText !== liveText;
}

// True when sw.js on the website is still this release. `liveText` is the website's sw.js.
function sameRelease(liveText) {
  return typeof liveText === "string" && liveText.includes('"' + VERSION + '"');
}

// Is a new release on its way? Either the browser is already installing the new worker, or the website's
// sw.js no longer carries this VERSION. If it can't be read, say yes: doing nothing is always safe here.
function newReleaseComing() {
  const reg = self.registration;
  if (reg.installing || reg.waiting) return Promise.resolve(true);
  return fetch(new Request("sw.js", { cache: "no-cache" }))
    .then((res) => (res.ok ? res.text().then((text) => !sameRelease(text)) : true))
    .catch(() => true);
}

// Has cities.js changed on the website? If so, fetch the whole set again and swap it in together, then tell
// any open page. Nothing is touched unless every file arrives, so no signal, or a weak one, changes nothing.
// Nothing is touched either when a new release is coming: that worker brings its own whole set.
let checking = null;
function checkForNewPrices() {
  if (checking) return checking;
  checking = caches.open(VERSION)
    .then((c) => Promise.all([c.match("cities.js"), fetch(new Request("cities.js", { cache: "no-cache" }))])
      .then(([saved, live]) => {
        if (!saved || !live.ok) return false;
        return Promise.all([saved.text(), live.text()]).then(([a, b]) => pricesChanged(a, b));
      })
      .then((changed) => (changed ? newReleaseComing().then((coming) => !coming) : false))
      .then((changed) => {
        if (!changed) return false;
        return Promise.all(SHELL.map((file) => fetch(fresh(file)).then((res) => {
          if (!res.ok) throw new Error("Couldn't fetch " + file);
          return [file, res];
        })))
          .then((set) => Promise.all(set.map(([file, res]) => c.put(file, res))))
          .then(() => self.clients.matchAll({ type: "window" }))
          .then((pages) => { pages.forEach((p) => p.postMessage({ type: "bule-updated" })); return true; });
      }))
    .finally(() => { checking = null; });
  return checking;
}

// Files that aren't part of the set (the price pages' own stylesheet, the extra lettering): the saved copy at
// once, refreshed in the background.
function staleWhileRevalidate(req, cacheName) {
  return caches.open(cacheName).then((c) =>
    c.match(req).then((hit) => {
      const latest = fetch(req)
        .then((res) => { if (res.ok) c.put(req, res.clone()); return res; })
        .catch(() => hit);
      return hit || latest;
    })
  );
}
