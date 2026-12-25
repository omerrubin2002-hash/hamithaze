/**
 * קוד האפליקציה: רשת קודם, ואם אין רשת (או שהיא איטית) — מהמטמון.
 * תמונות: מטמון קודם. הן לא יורדות מעצמן; ההורדה המלאה מופעלת מכפתור בלובי (js/offline.js).
 */
const CACHE_NAME = 'hamithaze-v21';
// לא לשנות את השם: זה מה ששומר את התמונות בטלפונים שכבר הורידו אותן
const MEDIA_CACHE = 'hamithaze-media-v5';
const AI_IMAGE_CACHE = 'hamithaze-ai-images';
const NETWORK_TIMEOUT_MS = 4000;

const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/style.css',
  './assets/fonts/heebo-hebrew.woff2',
  './assets/fonts/heebo-latin.woff2',
  './icons/icon.svg',
  './icons/icon-maskable.svg',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './js/app.js',
  './js/engine.js',
  './js/fairness.js',
  './js/session.js',
  './js/navigation.js',
  './js/offline.js',
  './js/storage.js',
  './js/feedback.js',
  './js/transport.js',
  './js/ai-pack.js',
  './js/nano-banana.js',
  './js/party-modes.js',
  './js/social-modes.js',
  './js/qr.js',
  './js/room.js',
  './js/vendor/peerjs.min.js',
  './js/data/categories.js',
  './js/data/pairs.js',
  './js/data/locations.js',
  './js/data/location-groups.js',
  './js/data/questions.js',
  './js/data/party-games.js',
  './js/data/draft20-pack-a.js',
  './js/data/draft20-pack-b.js',
  './js/data/draft20-pack-c.js',
  './js/data/social-games.js',
  './js/data/image-credits.js',
  './data/prices-live.json',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(CORE_ASSETS.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  const keep = new Set([CACHE_NAME, MEDIA_CACHE, AI_IMAGE_CACHE]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !keep.has(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function serveMedia(request) {
  const cache = await caches.open(MEDIA_CACHE);
  const cached = await cache.match(request.url);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.status === 200) cache.put(request.url, response.clone()).catch(() => {});
  return response;
}

// כשהדף עצמו הוגש מהמטמון, גם שאר הקבצים מגיעים משם — כדי לא לערבב שתי גרסאות
let preferCacheUntil = 0;

async function serveCode(request) {
  const cache = await caches.open(CACHE_NAME);
  const isPage = request.mode === 'navigate';
  const fromCache = async () =>
    (await cache.match(request, { ignoreSearch: true })) || (isPage ? cache.match('./index.html') : undefined);

  if (!isPage && Date.now() < preferCacheUntil) {
    const cached = await fromCache();
    if (cached) return cached;
  }

  const network = fetch(request, { cache: 'no-cache' }).then((response) => {
    if (response.status === 200) {
      const copy = response.clone();
      cache.put(isPage ? './index.html' : request, copy).catch(() => {});
    }
    return response;
  });
  const slow = new Promise((resolve) => setTimeout(resolve, NETWORK_TIMEOUT_MS)).then(() => null);

  let response = await Promise.race([network.catch(() => null), slow]);
  if (response) return response;
  response = await fromCache();
  if (response) {
    if (isPage) preferCacheUntil = Date.now() + 15000;
    network.catch(() => {});
    return response;
  }
  return network;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (/\/assets\/(d20|pg|pics)\//.test(url.pathname)) event.respondWith(serveMedia(request));
  else event.respondWith(serveCode(request));
});
