const CACHE = 'xiaochao-bawang-v4'

self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', event => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return
  // The server's API answers (notices, admin session and list) are live state: never from or into the cache.
  if (url.pathname.startsWith('/api/')) return
  // Cloud backup, ICE credentials and the other live endpoints must never be served from the cache.
  if (url.pathname === '/__sync' || url.pathname.startsWith('/__sync/') || url.pathname === '/__ice') return

  // A page that reloads or leaves while a streamed .wasm passes through here gets it aborted, and every later load on that
  // page fails. The browser fetches it itself; the copy kept on the side is only for offline.
  if (url.pathname.endsWith('.wasm')) {
    if (!self.navigator.onLine) event.respondWith(caches.match(request).then(cached => cached || fetch(request)))
    else event.waitUntil(caches.open(CACHE).then(async cache => { if (!await cache.match(request)) await cache.add(request) }).catch(() => {}))
    return
  }

  // HTML and JSON must always see the current app/runtime state.
  if (request.mode === 'navigate' || request.url.endsWith('.json')) {
    event.respondWith(fetch(request).catch(() => caches.match(request)))
    return
  }

  event.respondWith(
    caches.match(request).then(cached => cached || fetch(request).then(response => {
      // Only successful responses: this is cache-first, so a cached 404 or 500 from a deploy or a restart
      // would be served for that runtime file from then on.
      if (response.ok && response.type === 'basic') {
        const copy = response.clone()
        caches.open(CACHE).then(cache => cache.put(request, copy))
      }
      return response
    })),
  )
})
