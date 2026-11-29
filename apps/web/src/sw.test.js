import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

const source = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8')
const ORIGIN = 'https://bawang.example'

// Runs sw.js in a bare worker scope and returns its fetch handler.
function loadFetchHandler() {
  const listeners = {}
  const self = { location: { origin: ORIGIN }, addEventListener: (type, listener) => { listeners[type] = listener } }
  const caches = { match: async () => undefined, open: async () => ({ put: async () => {} }) }
  vm.runInNewContext(source, { self, caches, fetch: async () => new Response('fresh'), URL, Promise })
  return listeners.fetch
}

function handles(url, { method = 'GET', mode = 'cors' } = {}) {
  let responded = false
  loadFetchHandler()({ request: { url, method, mode }, respondWith: () => { responded = true } })
  return responded
}

test('server API requests bypass the service worker, so admin and notice data are never served from its cache', () => {
  assert.equal(handles(`${ORIGIN}/api/notices`), false)
  assert.equal(handles(`${ORIGIN}/api/admin/notices`), false)
  assert.equal(handles(`${ORIGIN}/api/admin/session`), false)
  assert.equal(handles(`${ORIGIN}/api/admin/notices`, { method: 'POST' }), false)
})

test('the app shell and its runtime files still go through the service worker', () => {
  assert.equal(handles(`${ORIGIN}/`, { mode: 'navigate' }), true)
  assert.equal(handles(`${ORIGIN}/assets/index-abc123.js`), true)
  assert.equal(handles(`${ORIGIN}/games/catalog.json`), true)
  assert.equal(handles('https://other.example/api/notices'), false)
})
