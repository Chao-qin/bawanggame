import test from 'node:test'
import assert from 'node:assert/strict'
import { mrpBadges, mrpFileUrl, MRP_REMOTE_BASE, normalizeMrpEntry, resolveMrpSource } from './maopao.js'

const catalog = [
  { file: 'a b.mrp', name: 'A', bundled: true, compat: 'alive', size: 120 },
  { file: 'c.mrp', name: 'C', bundled: false, compat: 'frozen', size: 340 },
  { file: 'd.mrp', name: 'D', size: 0 },
]
const fetchCatalog = async () => ({ ok: true, json: async () => catalog })

test('a packed game loads locally, an unpacked one from the public mirror', () => {
  assert.equal(mrpFileUrl('a b.mrp', catalog[0]), '/maopao/public/mrps/a%20b.mrp')
  assert.equal(mrpFileUrl('c.mrp', catalog[1]), MRP_REMOTE_BASE + 'c.mrp')
  // The desktop server's catalog has no flag: every game is in its vendor checkout.
  assert.equal(mrpFileUrl('d.mrp', catalog[2]), '/maopao/public/mrps/d.mrp')
})

test('resolving from the catalog covers a game started from its URL', async () => {
  assert.equal((await resolveMrpSource('c.mrp', fetchCatalog)).url, MRP_REMOTE_BASE + 'c.mrp')
  assert.equal((await resolveMrpSource('a b.mrp', fetchCatalog)).url, '/maopao/public/mrps/a%20b.mrp')
  assert.equal((await resolveMrpSource('missing.mrp', fetchCatalog)).url, '/maopao/public/mrps/missing.mrp')
  assert.equal((await resolveMrpSource('c.mrp', async () => { throw new Error('offline') })).url, '/maopao/public/mrps/c.mrp')
})

test('a source carries the catalog size for cross-origin download validation', async () => {
  assert.deepEqual(await resolveMrpSource('c.mrp', fetchCatalog), { url: MRP_REMOTE_BASE + 'c.mrp', size: 340 })
  assert.deepEqual(await resolveMrpSource('missing.mrp', fetchCatalog), { url: '/maopao/public/mrps/missing.mrp', size: 0 })
  assert.deepEqual(await resolveMrpSource('c.mrp', async () => { throw new Error('offline') }), { url: '/maopao/public/mrps/c.mrp', size: 0 })
})

test('library entries keep the availability fields and show them as badges', () => {
  const entries = catalog.map(normalizeMrpEntry)
  assert.deepEqual(entries.map((entry) => [entry.bundled, entry.compat]), [[true, 'alive'], [false, 'frozen'], [true, null]])
  assert.deepEqual(entries.map(mrpBadges), [[], ['需联网', '可能无法运行'], []])
})
