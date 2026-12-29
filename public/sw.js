// DOIT AI Service Worker — Versioned public shell cache ONLY.
// Strict privacy & security contract (Section 09):
// - Never cache /api/* responses, RSC flight requests (?_rsc), signed URLs, auth callbacks, or user audio/media.
// - Never cache personal learner content in shared HTTP caches (stored in Dexie IndexedDB instead).

const CACHE_NAME = 'doit-ai-shell-v7';
const SHELL_PRECACHE = ['/', '/today', '/progress'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.allSettled(SHELL_PRECACHE.map((route) => cache.add(route).catch(() => undefined)))
      )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/')) return;
  if (url.searchParams.has('token') || url.searchParams.has('sig')) return;

  // Never intercept Next.js App Router RSC payload, prefetch, or server action fetches!
  const accept = request.headers.get('accept') || '';
  if (
    url.searchParams.has('_rsc') ||
    request.headers.get('RSC') === '1' ||
    request.headers.get('next-router-prefetch') === '1' ||
    request.headers.get('next-router-state-tree') !== null ||
    request.headers.get('next-action') !== null ||
    accept.includes('text/x-component')
  ) {
    return;
  }

  // Network-first ONLY for full document HTML navigations
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const cacheControl = (response.headers.get('cache-control') || '').toLowerCase();
          if (
            response.ok &&
            response.type === 'basic' &&
            !cacheControl.includes('no-store') &&
            !cacheControl.includes('private')
          ) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => undefined);
          }
          return response;
        })
        .catch(() =>
          caches
            .match(request)
            .then(
              (cached) =>
                cached ||
                (url.pathname === '/'
                  ? caches.match('/').then((home) => home || Response.error())
                  : Response.error())
            )
        )
    );
    return;
  }

  // Cache-first for immutable hashed Next.js static chunks
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request)
            .then((response) => {
              if (response.ok && response.type === 'basic') {
                const copy = response.clone();
                caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => undefined);
              }
              return response;
            })
            .catch(() => Response.error())
      )
    );
    return;
  }

  // Stale-while-revalidate for unversioned static assets (icons, wasm, models)
  if (
    url.pathname.startsWith('/icons/') ||
    url.pathname.startsWith('/wasm/') ||
    url.pathname.startsWith('/models/')
  ) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((response) => {
            if (response.ok && response.type === 'basic') {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => undefined);
            }
            return response;
          })
          .catch(() => cached || Response.error());

        return cached || networkFetch;
      })
    );
  }
});
