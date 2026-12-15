import assert from 'node:assert/strict'
import test from 'node:test'
import { applySaveImport, createSaveCatalog, planSaveImport, saveRow } from './save-catalog.js'

function adapter(platform, rows, extra = {}) {
  const calls = []
  return {
    platform,
    capabilities: ['list', 'export', 'import'],
    calls,
    async list(gameKey) { calls.push(['list', gameKey]); return rows },
    async exportSlot(id) { calls.push(['export', id]); return { format: 'x', files: [{ path: id }] } },
    async importSlot(payload, options) { calls.push(['import', payload.slot, options]); return payload.slot },
    ...extra,
  }
}

const row = (over = {}) => saveRow({ platform: 'j2me', id: 'a', gameKey: 'g', gameName: '游戏', slot: 'A', at: 10, bytes: 5, ...over })

test('normalises rows and lists every runtime newest first', async () => {
  const a = adapter('j2me', [{ id: 'a', gameKey: 'g', gameName: 'J', slot: 'A', at: 10, bytes: 5 }])
  const b = adapter('flash', [{ id: 'b', gameKey: 'g', gameName: 'F', slot: 'B', at: 20, bytes: 7, kind: 'auto' }])
  const catalog = createSaveCatalog([a, b])
  const rows = await catalog.list()
  assert.deepEqual(rows.map((item) => item.slot), ['B', 'A'])
  assert.equal(rows[0].platform, 'flash')
  assert.equal(rows[0].kind, 'auto')
  assert.equal(rows[0].fileCount, 1)
  assert.deepEqual(catalog.platforms(), ['j2me', 'flash'])
})

test('one platform can be listed alone and unknown platforms fail clearly', async () => {
  const catalog = createSaveCatalog([adapter('j2me', [])])
  assert.deepEqual(await catalog.list({ platform: 'j2me', gameKey: 'g' }), [])
  assert.throws(() => catalog.capabilities('nope'), /没有 nope 的存档适配器/)
})

test('export and import route to the owning adapter', async () => {
  const a = adapter('flash', [])
  const catalog = createSaveCatalog([a])
  const exported = await catalog.exportSlot({ platform: 'flash', id: 'f1' })
  assert.equal(exported.files[0].path, 'f1')
  const name = await catalog.importSlot({ platform: 'flash', gameKey: 'g', payload: { slot: 'S' } })
  assert.equal(name, 'S')
  assert.deepEqual(a.calls, [['export', 'f1'], ['import', 'S', { gameKey: 'g', name: 'S', replace: false }]])
})

test('plan keeps a newer local slot and applies an older package slot', () => {
  const local = [row({ at: 200 })]
  const pkg = { slots: [row({ at: 100 }), row({ id: 'b', slot: 'B', at: 300 })] }
  const plan = planSaveImport(pkg, local)
  assert.equal(plan.apply.length, 1)
  assert.equal(plan.apply[0].slot.slot, 'B')
  assert.equal(plan.report.newer, 1)
  assert.equal(plan.report.apply, 1)
  assert.equal(plan.report.skip, 1)
})

test('plan marks a replacement and can refuse another game', () => {
  const pkg = { slots: [row({ at: 300 })] }
  const replace = planSaveImport(pkg, [row({ at: 100 })])
  assert.equal(replace.apply.length, 1)
  assert.equal(replace.report.overwrite, 1)
  assert.equal(replace.report.skip, 0)

  const cross = planSaveImport(pkg, [], { gameKey: 'other' })
  assert.equal(cross.apply.length, 0)
  assert.equal(cross.report.crossGame, 1)
})

test('apply snapshots first, imports each slot and reports one failure without stopping the rest', async () => {
  const imported = []
  const catalog = {
    async importSlot({ payload }) {
      imported.push(payload.slot)
      if (payload.slot === 'bad') throw new Error('坏了')
      return payload.slot
    },
  }
  const plan = { apply: [{ slot: row({ slot: 'A' }) }, { slot: row({ id: 'b', slot: 'bad' }) }, { slot: row({ id: 'c', slot: 'C' }) }] }
  const snapshots = []
  const result = await applySaveImport(plan, { catalog, beforeApply: async (value) => snapshots.push(value) })
  assert.equal(snapshots.length, 1)
  assert.deepEqual(imported, ['A', 'bad', 'C'])
  assert.deepEqual(result.applied.map((item) => item.slot.slot), ['A', 'C'])
  assert.deepEqual(result.failed.map((item) => item.slot.slot), ['bad'])
})

test('apply aborts before writing when the pre-import snapshot fails', async () => {
  let imported = 0
  const plan = { apply: [{ slot: row() }] }
  await assert.rejects(
    applySaveImport(plan, { catalog: { async importSlot() { imported += 1 } }, beforeApply: async () => { throw new Error('快照失败') } }),
    /快照失败/,
  )
  assert.equal(imported, 0)
})
test('apply tells the adapter to replace an existing slot, and rollback can replace all', async () => {
  const calls = []
  const catalog = { async importSlot(request) { calls.push(request); return request.payload.slot } }
  const existing = row({ slot: 'A', at: 1 })
  await applySaveImport({ apply: [{ slot: row({ slot: 'A' }), local: existing }] }, { catalog })
  await applySaveImport({ apply: [{ slot: row({ slot: 'B' }) }] }, { catalog, replaceAll: true })
  assert.deepEqual(calls.map((call) => [call.name, call.replace]), [['A', true], ['B', true]])
})

test('a gameKey narrows rows even when the adapter ignores it', async () => {
  const rows = [
    { id: 'a', gameKey: 'g1', gameName: 'One', slot: 'A', at: 10, bytes: 5 },
    { id: 'b', gameKey: 'flash:g2', gameName: 'Two', slot: 'B', at: 20, bytes: 6 },
  ]
  const catalog = createSaveCatalog([adapter('flash', rows)])
  assert.deepEqual((await catalog.list({ platform: 'flash', gameKey: 'g1' })).map((item) => item.id), ['a'])
  assert.deepEqual((await catalog.list({ platform: 'flash', gameKey: 'g2' })).map((item) => item.id), ['b'])
  assert.deepEqual((await catalog.list({ platform: 'flash', gameKey: 'flash:g1' })).map((item) => item.id), ['a'])
  assert.deepEqual(await catalog.list({ platform: 'flash', gameKey: 'g3' }), [])
})
