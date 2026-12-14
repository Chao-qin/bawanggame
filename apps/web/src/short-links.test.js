import assert from 'node:assert/strict'
import test from 'node:test'
import { createShortLink, shareApiUrl } from './short-links.js'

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