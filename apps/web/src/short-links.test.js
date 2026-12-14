import assert from 'node:assert/strict'
import test from 'node:test'
import { copyShareLink, createShortLink, shareApiUrl } from './short-links.js'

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
  const url = await createShortLink('/play/j2me/a.jar?src=jar', {
    api: '/api/share-links',
    fetchImpl: async (target, init) => {
      request = { target, init }
      return new Response(JSON.stringify({ url: 'https://bawanggame.asia/s/7KD2QM9' }), { status: 200 })
    },
  })
  assert.equal(url, 'https://bawanggame.asia/s/7KD2QM9')
  assert.equal(request.target, '/api/share-links')
  assert.equal(request.init.method, 'POST')
  assert.equal(request.init.credentials, 'omit')
  assert.deepEqual(JSON.parse(request.init.body), { route: '/play/j2me/a.jar?src=jar' })
})

test('fails closed to the long link instead of throwing', async () => {
  const route = '/play/j2me/a.jar?src=jar'
  assert.equal(await createShortLink(route, { api: '', fetchImpl: async () => new Response('') }), '')
  assert.equal(await createShortLink(route, { api: '/api/share-links', fetchImpl: async () => new Response('{}', { status: 500 }) }), '')
  assert.equal(await createShortLink(route, { api: '/api/share-links', fetchImpl: async () => new Response('not json', { status: 200 }) }), '')
  assert.equal(await createShortLink(route, { api: '/api/share-links', fetchImpl: async () => new Response(JSON.stringify({ url: 'javascript:alert(1)' }), { status: 200 }) }), '')
  assert.equal(await createShortLink(route, { api: '/api/share-links', fetchImpl: async () => { throw new Error('offline') } }), '')
  assert.equal(await createShortLink('', { api: '/api/share-links', fetchImpl: async () => new Response('') }), '')
})

test('copies the long link first and upgrades it to the short link', async () => {
  const copied = []
  const result = await copyShareLink('/play/j2me/a.jar?src=jar', {
    longUrl: 'https://bawanggame.asia/#/play/j2me/a.jar?src=jar',
    copy: async (value) => { copied.push(value) },
    create: async () => 'https://www.bawanggame.asia/s/7KD2QM9',
  })
  assert.deepEqual(copied, ['https://bawanggame.asia/#/play/j2me/a.jar?src=jar', 'https://www.bawanggame.asia/s/7KD2QM9'])
  assert.deepEqual(result, { link: 'https://www.bawanggame.asia/s/7KD2QM9', short: true })
})

test('keeps the long link when the short link is unavailable or cannot be copied', async () => {
  const longUrl = 'https://bawanggame.asia/#/play/j2me/a.jar?src=jar'
  const base = { longUrl, create: async () => '' }
  let copied = []
  let result = await copyShareLink('/play/j2me/a.jar?src=jar', { ...base, copy: async (value) => { copied.push(value) } })
  assert.deepEqual(copied, [longUrl])
  assert.deepEqual(result, { link: longUrl, short: false })

  copied = []
  result = await copyShareLink('/play/j2me/a.jar?src=jar', {
    longUrl,
    create: async () => 'https://www.bawanggame.asia/s/7KD2QM9',
    copy: async (value) => { copied.push(value); if (value.endsWith('/7KD2QM9')) throw new Error('denied') },
  })
  assert.deepEqual(copied, [longUrl, 'https://www.bawanggame.asia/s/7KD2QM9'])
  assert.deepEqual(result, { link: longUrl, short: false })
})

test('a later share wins and stops the earlier one before it changes the clipboard again', async () => {
  let current = true
  let copied = []
  let createCalls = 0
  const pending = copyShareLink('/play/j2me/a.jar?src=jar', {
    longUrl: 'https://bawanggame.asia/#/play/j2me/a.jar?src=jar',
    copy: async (value) => { copied.push(value) },
    create: async () => { createCalls += 1; current = false; return 'https://www.bawanggame.asia/s/OLD' },
    current: () => current,
  })
  assert.deepEqual(await pending, { stale: true })
  assert.deepEqual(copied, ['https://bawanggame.asia/#/play/j2me/a.jar?src=jar'])
  assert.equal(createCalls, 1)

  current = false
  copied = []
  const staleBeforeCreate = await copyShareLink('/play/j2me/a.jar?src=jar', {
    longUrl: 'https://bawanggame.asia/#/play/j2me/a.jar?src=jar',
    copy: async (value) => { copied.push(value) },
    create: async () => { createCalls += 1; return 'https://www.bawanggame.asia/s/LATE' },
    current: () => current,
  })
  assert.deepEqual(staleBeforeCreate, { stale: true })
  assert.equal(createCalls, 1)
})

test('a failed first copy is reported instead of pretending a link was copied', async () => {
  await assert.rejects(() => copyShareLink('/play/j2me/a.jar?src=jar', {
    longUrl: 'https://bawanggame.asia/#/play/j2me/a.jar?src=jar',
    copy: async () => { throw new Error('denied') },
    create: async () => 'https://www.bawanggame.asia/s/7KD2QM9',
  }), /denied/)
})

test('stops waiting for a late server', async () => {
  const started = Date.now()
  const url = await createShortLink('/play/j2me/a.jar?src=jar', {
    api: '/api/share-links',
    timeout: 20,
    fetchImpl: (target, init) => new Promise((resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(new Error('aborted')))
    }),
  })
  assert.equal(url, '')
  assert.ok(Date.now() - started < 1000)
})
