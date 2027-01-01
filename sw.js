'use strict';

// Change this number whenever you want every device to drop its old cached files,
// and change the ?v= number on app.js and styles.css here and in index.html to match.
const CACHE = 'diet-chamba-v41';
// Photos of the pages, kept by app.js; they stay when the files above change.
const PHOTOS = 'diet-chamba-photos';
const SHELL = [
  './',
  './index.html',
  './styles.css?v=37',
  './theme.js?v=36',
  './phone-size.js?v=1',
  './signed-in.js?v=37',
  './pages.js?v=36',
  './app.js?v=36',
  './staff.js?v=39',
  './staff-api.js?v=6',
  './fonts/inter-latin.woff2',
  './manifest.webmanifest',
  './images/diet-saru.jpg',
  './images/organizational-chart.jpg',
  './icons/icon-192.png',
  './icons/logo-192.png',
  './icons/favicon-32.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', function(event) {
  event.waitUntil(
    caches.open(CACHE)
      .then(function(cache) { return cache.addAll(SHELL); })
      .then(function() { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function(event) {
  event.waitUntil(
    caches.keys()
      .then(function(keys) {
        return Promise.all(keys.filter(function(k) { return k !== CACHE && k !== PHOTOS; })
          .map(function(k) { return caches.delete(k); }));
      })
      .then(function() { return self.clients.claim(); })
  );
});

// Files whose address names their version (?v=...) and the font never change: from the saved copy
// at once. Everything else is network first, so updates you publish reach people straight away.
// If the network fails, fall back to the saved copy so the site still opens offline.
// Only this site's own files are handled: the saved pages (Apps Script, app.js) and the
// Google Drive links always go straight to the network.
self.addEventListener('fetch', function(event) {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (/[?&]v=\d/.test(url.search) || /\.woff2$/.test(url.pathname)) {
    event.respondWith(
      caches.open(CACHE).then(function(cache) {
        return cache.match(req).then(function(hit) {
          return hit || fetch(req).then(function(res) {
            if (res && res.ok) cache.put(req, res.clone());
            return res;
          });
        });
      })
    );
    return;
  }

  // The sign-in page fetches the staff pages ahead (staff.js): the browser's own copy will do while
  // it is fresh (GitHub Pages says 10 minutes), exactly as when the page itself is opened.
  const ahead = /\/(admin|staff-area)\.html$/.test(url.pathname);

  event.respondWith(
    // 'no-cache' asks the server whether a file changed, so a new page never runs old code.
    // (A page navigation can't take extra options, and browsers revalidate those anyway.)
    fetch(req.mode === 'navigate' || ahead ? req : new Request(req, { cache: 'no-cache' }))
      .then(function(res) {
        if (res && res.ok) {
          const copy = res.clone();
          // Saved without the # part: after signing in it holds Google's token for a moment.
          caches.open(CACHE).then(function(cache) { cache.put(url.href.split('#')[0], copy); });
        }
        return res;
      })
      .catch(function() {
        return caches.match(req).then(function(hit) {
          if (hit) return hit;
          if (req.mode === 'navigate') return caches.match('./index.html');
          return Response.error();
        });
      })
  );
});
