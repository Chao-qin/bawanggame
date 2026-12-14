import assert from 'node:assert/strict'
import test from 'node:test'
import { bytesToBase64, textToBase64 } from '../save-package.js'
import { createJ2meAdapter, createMrpAdapter } from './save-adapters.js'

test('J2ME rows use the runtime size and export through its legacy text format', async () => {
  const calls = []
  const saves = {
    async list() { return [{ key: 'g\nA', game: 'g', name: 'A', auto: false, at: 10, files: [{ path: '@rms/a' }] }] },
    size: () => 42,
    async exportText(key) {
      calls.push(['export', key])
      return JSON.stringify({ format: 'xiaochao-j2me-saves', version: 1, game: 'g', name: 'A', at: 10, files: [{ path: '@rms/a', data: bytesToBase64(new Uint8Array([1])) }] })
    },
    async importText(text, taken) { calls.push(['import', JSON.parse(text).name, taken]); return 'A' },
    async save(name) { calls.push(['save', name]); return name },
  }
  const adapter = createJ2meAdapter({ saves, gameKey: 'g', gameName: 'Game' })
  const rows = await adapter.list()
  assert.equal(rows[0].platform, 'j2me')
  assert.equal(rows[0].bytes, 42)
  assert.equal(rows[0].fileCount, 1)
  const slot = await adapter.exportSlot('g\nA')
  assert.equal(slot.files[0].path, '@rms/a')
  assert.match(slot.files[0].checksum, /^(sha256|fnv1a):/)
  await adapter.importSlot({ ...slot, gameKey: 'g', slot: 'A' }, { name: 'A' })
  await adapter.importSlot({ ...slot, gameKey: 'g', slot: 'A' }, { name: 'A', replace: true })
  assert.deepEqual(calls[0], ['export', 'g\nA'])
  assert.equal(calls[1][0], 'import')
  assert.equal(calls[1][1], 'A')
  assert.deepEqual(calls[2][2], [])
})

test('MRP rows and import keep the runtime payload shape', async () => {
  const calls = []
  const mrp = {
    async list() { return [{ key: 'mrp:g\nA', game: 'mrp:g', name: 'A', auto: true, at: 20, size: 7, files: [{ path: '/a' }] }] },
    async exportSlot() { return { format: 'xiaochao-mrp-saves', game: 'mrp:g', name: 'A', auto: true, at: 20, files: [{ path: '/a', data: textToBase64('x') }] } },
    async importSlot(payload, options) { calls.push({ payload, options }); return 'A' },
    async copy() {}, async flush() {},
  }
  const adapter = createMrpAdapter({ saves: mrp, gameKey: 'mrp:g', gameName: 'MRP' })
  const rows = await adapter.list()
  assert.equal(rows[0].kind, 'auto')
  assert.equal(rows[0].bytes, 7)
  const slot = await adapter.exportSlot('mrp:g\nA')
  assert.equal(slot.platform, 'mrp')
  assert.equal(slot.kind, 'auto')
  await adapter.importSlot(slot, { name: 'A', replace: true })
  assert.equal(calls[0].payload.format, 'xiaochao-mrp-saves')
  assert.equal(calls[0].payload.game, 'mrp:g')
  assert.equal(calls[0].payload.files[0].path, '/a')
  assert.deepEqual(calls[0].options, { replace: true })
})