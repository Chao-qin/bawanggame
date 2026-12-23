const CACHE = 'xiaochao-bawang-v8'

self.addEventListener('install', event => {
  // Keep one app-shell copy so a navigation that cannot reach the server still gets the page instead of a blank tab.
  event.waitUntil(caches.open(CACHE).then(cache => cache.add('/')).catch(() => {}).then(() => self.skipWaiting()))
})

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
    event.respondWith(fetch(request).catch(async () => {
      const cached = await caches.match(request)
      if (cached) return cached
      const shell = await caches.match('/')
      if (shell) return shell
      return new Response('<meta charset="utf-8"><title>小潮霸王</title><body style="font-family:system-ui;padding:40px"><h1>暂时连不上服务器</h1><p>网络恢复后刷新即可继续；本机存档不会丢失。</p></body>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
    }))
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
