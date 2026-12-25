import assert from 'node:assert/strict'
import test from 'node:test'
import { saveImportSnapshot, snapshotId } from './save-snapshots.js'

test('snapshot ids are time-sortable and unique enough', () => {
  const a = snapshotId(100, 'aaaaaa')
  const b = snapshotId(200, 'bbbbbb')
  assert.equal(a, '100-aaaaaa')
  assert.ok(a < b)
  assert.notEqual(snapshotId(100, 'aaaaaa'), snapshotId(100, 'cccccc'))
})

test('a non-package value is refused before touching storage', async () => {
  await assert.rejects(saveImportSnapshot({ format: 'other' }), /导入快照不是存档包/)
  await assert.rejects(saveImportSnapshot(null), /导入快照没有可回滚的内容/)
})