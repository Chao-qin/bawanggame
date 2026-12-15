import assert from 'node:assert/strict'
import test from 'node:test'
import { clearShortLinks, copyShareLink, createShortLink, SHORT_LINK_TTL_MS, shareApiUrl, shortLinkFor, warmShortLink } from './short-links.js'

const route = '/play/j2me/a.jar?src=jar'
const longUrl = 'https://bawanggame.asia/#/play/j2me/a.jar?src=jar'
const shortUrl = 'https://www.bawanggame.asia/s/7KD2QM9'

test('chooses the same-origin API for the web and the public site for the app page', () => {
  assert.equal(shareApiUrl('', { protocol: 'https:', hostname: 'bawanggame.asia' }), '/api/share-links')
  assert.equal(shareApiUrl('', { protocol: 'http:', hostname: 'localhost' }), '/api/share-links')
  assert.equal(shareApiUrl('', { protocol: 'http:', hostname: 'localhost' }, true), 'https://bawanggame.asia/api/share-links')
  assert.equal(shareApiUrl('', { protocol: 'http:', hostname: 'localhost', search: '?host=rn&launch=1' }), 'https://bawanggame.asia/api/share-links')
  assert.equal(shareApiUrl('', { protocol: 'file:', hostname: '' }), 'https://bawanggame.asia/api/share-links')
  assert.equal(shareApiUrl('https://share.example/api', { protocol: 'https:', hostname: 'x' }), 'https://share.example/api')
  assert.equal(shareApiUrl('off', { protocol: 'https:', hostname: 'x' }), '')
})

test('returns the short URL the server minted', async () => {
  let request
  const url = await createShortLink(route, {
    api: '/api/share-links',
    fetchImpl: async (target, init) => {
      request = { target, init }
      return new Response(JSON.stringify({ url: shortUrl }), { status: 200 })
    },
  })
  assert.equal(url, shortUrl)
  assert.equal(request.target, '/api/share-links')
  assert.equal(request.init.method, 'POST')
  assert.equal(request.init.credentials, 'omit')
  assert.deepEqual(JSON.parse(request.init.body), { route })
})

test('fails closed to the long link instead of throwing', async () => {
  assert.equal(await createShortLink(route, { api: '', fetchImpl: async () => new Response('') }), '')
  assert.equal(await createShortLink(route, { api: '/api/share-links', fetchImpl: async () => new Response('{}', { status: 500 }) }), '')
  assert.equal(await createShortLink(route, { api: '/api/share-links', fetchImpl: async () => new Response('not json', { status: 200 }) }), '')
  assert.equal(await createShortLink(route, { api: '/api/share-links', fetchImpl: async () => new Response(JSON.stringify({ url: 'javascript:alert(1)' }), { status: 200 }) }), '')
  assert.equal(await createShortLink(route, { api: '/api/share-links', fetchImpl: async () => { throw new Error('offline') } }), '')
  assert.equal(await createShortLink('', { api: '/api/share-links', fetchImpl: async () => new Response('') }), '')
})

test('prepares one link per route and reuses it for the next tap', async () => {
  clearShortLinks()
  let calls = 0
  const options = {
    api: '/api/share-links',
    fetchImpl: async () => {
      calls += 1
      return new Response(JSON.stringify({ url: shortUrl }), { status: 200 })
    },
  }
  const [first, second] = await Promise.all([warmShortLink(route, options), warmShortLink(route, options)])
  assert.equal(first, shortUrl)
  assert.equal(second, shortUrl)
  assert.equal(calls, 1)
  assert.equal(await warmShortLink(route, options), shortUrl)
  assert.equal(calls, 1)
  assert.equal(shortLinkFor(route, options), shortUrl)
  assert.equal(calls, 1)
})

test('forgets a failed request so the next share can try again', async () => {
  clearShortLinks()
  let calls = 0
  const options = {
    api: '/api/share-links',
    fetchImpl: async () => {
      calls += 1
      return calls === 1
        ? new Response('{}', { status: 503 })
        : new Response(JSON.stringify({ url: shortUrl }), { status: 200 })
    },
  }
  assert.equal(await warmShortLink(route, options), '')
  assert.equal(await warmShortLink(route, options), shortUrl)
  assert.equal(calls, 2)
})

test('re-asks the server when a prepared code is older than the cache TTL', async () => {
  clearShortLinks()
  let calls = 0
  let clock = 1_000
  const options = {
    api: '/api/share-links',
    now: () => clock,
    fetchImpl: async () => {
      calls += 1
      return new Response(JSON.stringify({ url: `${shortUrl}-${calls}` }), { status: 200 })
    },
  }
  assert.equal(await warmShortLink(route, options), `${shortUrl}-1`)
  clock += SHORT_LINK_TTL_MS - 1
  assert.equal(shortLinkFor(route, options), `${shortUrl}-1`)
  assert.equal(calls, 1)
  clock += 1
  const refreshed = shortLinkFor(route, options)
  assert.equal(typeof refreshed?.then, 'function')
  assert.equal(await refreshed, `${shortUrl}-2`)
  assert.equal(calls, 2)
})

test('copies a prepared short link as the only clipboard write', async () => {
  const copied = []
  const result = await copyShareLink(route, {
    longUrl,
    short: shortUrl,
    copy: async (value) => { copied.push(value) },
    copyDeferred: async () => { throw new Error('should not defer a prepared link') },
  })
  assert.deepEqual(copied, [shortUrl])
  assert.deepEqual(result, { link: shortUrl, short: true })
})

test('keeps one tap while the short link is still loading', async () => {
  const copied = []
  let deferred
  const result = await copyShareLink(route, {
    longUrl,
    short: Promise.resolve(shortUrl),
    copy: async (value) => { copied.push(value) },
    copyDeferred: async (text, fallback) => {
      deferred = { text, fallback }
      return text
    },
  })
  assert.deepEqual(copied, [])
  assert.equal(await deferred.text, shortUrl)
  assert.equal(deferred.fallback, longUrl)
  assert.deepEqual(result, { link: shortUrl, short: true })
})

test('reports the long link when the deferred write settles on it', async () => {
  const copied = []
  const result = await copyShareLink(route, {
    longUrl,
    short: Promise.resolve(''),
    copy: async (value) => { copied.push(value) },
    copyDeferred: async (text) => text,
  })
  assert.deepEqual(copied, [])
  assert.deepEqual(result, { link: longUrl, short: false })
})

test('copies the long link now when deferred clipboard writes are unavailable', async () => {
  const copied = []
  const result = await copyShareLink(route, {
    longUrl,
    short: Promise.resolve(shortUrl),
    copy: async (value) => { copied.push(value) },
    copyDeferred: async () => null,
  })
  assert.deepEqual(copied, [longUrl])
  assert.deepEqual(result, { link: longUrl, short: false })
})

test('falls back to the long link when a clipboard write is refused', async () => {
  let copied = []
  let result = await copyShareLink(route, {
    longUrl,
    short: shortUrl,
    copy: async (value) => { copied.push(value); if (value === shortUrl) throw new Error('denied') },
  })
  assert.deepEqual(copied, [shortUrl, longUrl])
  assert.deepEqual(result, { link: longUrl, short: false })

  copied = []
  result = await copyShareLink(route, {
    longUrl,
    short: Promise.resolve(shortUrl),
    copy: async (value) => { copied.push(value) },
    copyDeferred: async () => { throw new Error('denied') },
  })
  assert.deepEqual(copied, [longUrl])
  assert.deepEqual(result, { link: longUrl, short: false })
})

test('a later share wins and stops the earlier one before it writes the clipboard', async () => {
  let current = false
  let copied = []
  const staleBeforeStart = await copyShareLink(route, {
    longUrl,
    short: shortUrl,
    copy: async (value) => { copied.push(value) },
    current: () => current,
  })
  assert.deepEqual(staleBeforeStart, { stale: true })
  assert.deepEqual(copied, [])

  current = true
  const deferred = await copyShareLink(route, {
    longUrl,
    short: Promise.resolve(shortUrl),
    copy: async (value) => { copied.push(value) },
    copyDeferred: async (text) => { current = false; return text },
    current: () => current,
  })
  assert.deepEqual(deferred, { stale: true })
  assert.deepEqual(copied, [])
})

test('a later share refuses the earlier deferred write instead of overwriting the newer clipboard', async () => {
  let current = true
  let resolveShort
  const copied = []
  const pending = copyShareLink(route, {
    longUrl,
    short: new Promise((resolve) => { resolveShort = resolve }),
    copy: async (value) => { copied.push(value) },
    copyDeferred: async (text) => text,
    current: () => current,
  })
  current = false
  resolveShort(shortUrl)
  assert.deepEqual(await pending, { stale: true })
  assert.deepEqual(copied, [])
})

test('a failed first copy is reported instead of pretending a link was copied', async () => {
  await assert.rejects(() => copyShareLink(route, {
    longUrl,
    short: '',
    copy: async () => { throw new Error('denied') },
  }), /denied/)
})

test('stops waiting for a late server', async () => {
  const started = Date.now()
  const url = await createShortLink(route, {
    api: '/api/share-links',
    timeout: 20,
    fetchImpl: (target, init) => new Promise((resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(new Error('aborted')))
    }),
  })
  assert.equal(url, '')
  assert.ok(Date.now() - started < 1000)
})
