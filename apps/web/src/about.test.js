import assert from 'node:assert/strict'
import test from 'node:test'
import { buildText, checkUpdate, decideUpdate } from './about.js'

const feed = (version) => ({ v: 1, release: version ? { id: 'r', version, title: '新版', body: '' } : null, notices: [] })

test('a newer release is offered, the same or older one is not', () => {
  assert.equal(decideUpdate(feed('1.9.0'), '1.8.0').state, 'available')
  assert.equal(decideUpdate(feed('1.8.0'), '1.8.0').state, 'latest')
  assert.equal(decideUpdate(feed('1.7.2'), '1.8.0').state, 'latest')
  assert.equal(decideUpdate(feed(null), '1.8.0').state, 'none')
})

test('a check with no feed, a failed request and a good feed are three different answers', async () => {
  assert.deepEqual(await checkUpdate({ embedded: true, appVersion: '1.8.0' }), { state: 'unavailable' })
  const failing = async () => { throw new Error('offline') }
  assert.equal((await checkUpdate({ configured: '/api/notices', appVersion: '1.8.0', fetcher: failing })).state, 'offline')
  const ok = async () => ({ ok: true, json: async () => feed('1.9.0') })
  assert.deepEqual(await checkUpdate({ configured: '/api/notices', appVersion: '1.8.0', fetcher: ok }), { state: 'available', version: '1.9.0', url: '' })
})

test('the build stamp falls back to a readable label', () => {
  assert.equal(buildText('2026-12-15T10:00:00Z'), '2026-12-15T10:00:00Z')
  assert.equal(buildText(''), '本地开发版')
  assert.equal(buildText(undefined), '本地开发版')
})