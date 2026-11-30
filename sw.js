const CACHE_NAME = 'deadryx-cache-v18';

// Core local files cached synchronously during service worker install
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './analysis.html',
  './memories.html',
  './notes.html',
  './privacy.html',
  './404.html',
  './styles.css',
  './script.js',
  './shared.js',
  './stats.js',
  './tools.js',
  './bmi.js',
  './notes.js',
  './analysis.js',
  './memories.js',
  './gdrive-sync.js',
  './logo.png',
  './logo-96.png',
  './favicon.png',
  './icon-192.png',
  './manifest.json'
];

// Trusted third-party static libraries pre-cached on best-effort basis
const OPTIONAL_CDN_ASSETS = [
  'https://cdn.jsdelivr.net/npm/canvas-confetti@1.9.4/dist/confetti.browser.min.js',
  'https://cdn.jsdelivr.net/npm/chart.js@4.6.2/dist/chart.umd.min.js'
];

const CACHEABLE_CDN_HOSTS = new Set([
  'cdn.jsdelivr.net',
  'fonts.googleapis.com',
  'fonts.gstatic.com'
]);

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => {
      return cache.addAll(ASSETS_TO_CACHE).then(() => {
        return Promise.all(
          OPTIONAL_CDN_ASSETS.map(url => cache.add(url).catch(() => {}))
        );
      });
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(cacheNames => {
      return Promise.all(
        cacheNames.filter(name => name !== CACHE_NAME)
          .map(name => caches.delete(name))
      );
    })
  );
  self.clients.claim();
});

function isCacheableGetRequest(request, response) {
  if (!request || request.method !== 'GET' || !response || response.status !== 200) {
    return false;
  }
  try {
    const reqUrl = new URL(request.url);
    if (response.type === 'basic' && reqUrl.origin === self.location.origin) {
      return true;
    }
    // Never cache private OAuth / Google Drive API responses in Cache Storage
    if (response.type === 'cors' && CACHEABLE_CDN_HOSTS.has(reqUrl.hostname)) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

// Network-first strategy for dynamic updates, falling back cleanly when offline
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  if (!event.request.url.startsWith('http')) return;

  event.respondWith(
    fetch(event.request)
      .then(response => {
        if (isCacheableGetRequest(event.request, response)) {
          const responseToCache = response.clone();
          caches.open(CACHE_NAME)
            .then(cache => cache.put(event.request, responseToCache))
            .catch(() => {});
        }
        return response;
      })
      .catch(() => {
        return caches.match(event.request, { ignoreSearch: true }).then(cached => {
          if (cached) return cached;
          if (event.request.mode === 'navigate') {
            return caches.match('./index.html').then(fallback => fallback || Response.error());
          }
          return Response.error();
        });
      })
  );
});
