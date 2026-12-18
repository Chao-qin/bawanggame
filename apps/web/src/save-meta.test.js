import assert from 'node:assert/strict'
import test from 'node:test'
import { countSaveMeta, exportSaveMeta, getSaveMeta, importSaveMeta, saveMetaKey, SAVE_META_KEY, SAVE_TAG_MAX, setSaveMeta } from './save-meta.js'

function memory(initial = {}) {
  const values = new Map(Object.entries(initial))
  return { values, getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }
}

const slot = { platform: 'j2me', gameKey: 'g', slot: '存档 1' }

test('stars and tags are stored per slot and cleared together', () => {
  const storage = memory()
  assert.deepEqual(getSaveMeta(slot, storage), { starred: false, tag: '', updatedAt: 0 })
  setSaveMeta(slot, { starred: true, tag: '  第三章  ' }, storage, () => 10)
  assert.deepEqual(getSaveMeta(slot, storage), { starred: true, tag: '第三章', updatedAt: 10 })
  setSaveMeta(slot, { starred: false, tag: '' }, storage, () => 20)
  assert.equal(storage.getItem(SAVE_META_KEY), '{}')
})

test('tags are capped and a different slot is independent', () => {
  const storage = memory()
  setSaveMeta(slot, { tag: '字'.repeat(SAVE_TAG_MAX + 5) }, storage)
  assert.equal(Array.from(getSaveMeta(slot, storage).tag).length, SAVE_TAG_MAX)
  assert.equal(getSaveMeta({ ...slot, slot: '存档 2' }, storage).tag, '')
  assert.equal(saveMetaKey(slot), 'j2me\ng\n存档 1')
})

test('export and import merge without overwriting a newer local mark', () => {
  const from = memory()
  setSaveMeta(slot, { starred: true, tag: '里程碑' }, from, () => 10)
  const exported = exportSaveMeta(from)
  const to = memory()
  assert.equal(importSaveMeta(exported, to), 1)
  assert.equal(getSaveMeta(slot, to).tag, '里程碑')
  setSaveMeta(slot, { tag: '本地更新' }, to, () => 30)
  assert.equal(importSaveMeta(exported, to), 0)
  assert.equal(getSaveMeta(slot, to).tag, '本地更新')
  assert.equal(importSaveMeta({ bad: 'x' }, to), 0)
  assert.equal(countSaveMeta(exported), 1)
  assert.equal(countSaveMeta({ a: { starred: false, tag: '' }, b: { tag: 'x' } }), 1)
  assert.equal(importSaveMeta(null, to), 0)
})