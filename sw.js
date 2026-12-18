const CACHE_NAME = 'hamithaze-v10';

const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/style.css',
  './icons/icon.svg',
  './icons/icon-maskable.svg',
  './js/app.js',
  './js/engine.js',
  './js/storage.js',
  './js/feedback.js',
  './js/transport.js',
  './js/ai-pack.js',
  './js/nano-banana.js',
  './js/party-modes.js',
  './js/data/categories.js',
  './js/data/pairs.js',
  './js/data/locations.js',
  './js/data/questions.js',
  './js/data/party-games.js',
  './assets/d20/steak.jpg',
  './assets/d20/shawarma.jpg',
  './assets/d20/pizza.jpg',
  './assets/d20/sushi.jpg',
  './assets/d20/burger.jpg',
  './assets/d20/falafel.jpg',
  './assets/d20/knafeh.jpg',
  './assets/d20/souffle.jpg',
  './assets/d20/ferrari.jpg',
  './assets/d20/pool.jpg',
  './assets/d20/gamingpc.jpg',
  './assets/d20/maldives.jpg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(CORE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);

  const isFontOrMedia =
    url.origin === 'https://fonts.googleapis.com' ||
    url.origin === 'https://fonts.gstatic.com' ||
    url.origin === 'https://upload.wikimedia.org';
  const isSameOrigin = url.origin === self.location.origin;

  if (!isSameOrigin && !isFontOrMedia) return;

  // פונטים ותמונות מ-Wikimedia: Cache-First כדי שיעבדו מהר וגם אופליין
  if (isFontOrMedia) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        if (cached) return cached;
        return fetch(event.request)
          .then((response) => {
            if (response && (response.status === 200 || response.type === 'opaque')) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
            }
            return response;
          })
          .catch(() => cached);
      })
    );
    return;
  }

  // קובצי האפליקציה (HTML/CSS/JS): Network-First עם גיבוי מיידי לקאש באופליין
  // כך HTML ו-JS תמיד תואמים באותה גרסה כשיש אינטרנט, ועובדים 100% אופליין בלי אינטרנט!
  event.respondWith(
    fetch(event.request, { cache: 'no-cache' })
      .then((response) => {
        if (response && response.status === 200) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, copy);
            if (event.request.mode === 'navigate') {
              cache.put('./index.html', response.clone());
            }
          });
        }
        return response;
      })
      .catch(() =>
        caches
          .match(event.request, { ignoreSearch: true })
          .then((cached) =>
            cached || (event.request.mode === 'navigate' ? caches.match('./index.html') : undefined)
          )
      )
  );
});
