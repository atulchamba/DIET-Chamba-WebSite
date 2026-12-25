'use strict';

// Change this number whenever you want every device to drop its old cached files,
// and change the ?v= number on app.js and styles.css here and in index.html to match.
const CACHE = 'diet-chamba-v28';
const SHELL = [
  './',
  './index.html',
  './styles.css?v=28',
  './app.js?v=28',
  './fonts/inter-latin.woff2',
  './manifest.webmanifest',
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
        return Promise.all(keys.filter(function(k) { return k !== CACHE; })
          .map(function(k) { return caches.delete(k); }));
      })
      .then(function() { return self.clients.claim(); })
  );
});

// Network first, so updates you publish reach people straight away.
// If the network fails, fall back to the saved copy so the site still opens offline.
// Only this site's own files are handled: the document list (Apps Script) and the
// Google Drive links always go straight to the network.
self.addEventListener('fetch', function(event) {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    // 'no-cache' asks the server whether a file changed, so a new page never runs old code.
    // (A page navigation can't take extra options, and browsers revalidate those anyway.)
    fetch(req.mode === 'navigate' ? req : new Request(req, { cache: 'no-cache' }))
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
