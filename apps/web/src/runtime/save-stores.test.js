import assert from 'node:assert/strict'
import test from 'node:test'
import { chooseSaveName, pendingRestoreValue, portableFiles } from './save-stores.js'

test('chooseSaveName keeps the requested name and suffixes collisions', () => {
  assert.equal(chooseSaveName([], '苏州城'), '苏州城')
  assert.equal(chooseSaveName(['苏州城'], '苏州城'), '苏州城 (2)')
  assert.equal(chooseSaveName(['苏州城', '苏州城 (2)'], '苏州城'), '苏州城 (3)')
  assert.equal(chooseSaveName([], '   '), '存档')
})

test('portableFiles turns Blob and byte-array files into base64 entries', async () => {
  const files = await portableFiles('j2me', {
    files: [
      { path: '@rms/a', data: new Blob([new Uint8Array([0, 1, 255])]) },
      { path: '/card/b', data: new Uint8Array([2, 3]) },
    ],
  })
  assert.deepEqual(files.map((file) => file.path), ['@rms/a', '/card/b'])
  assert.deepEqual([...Buffer.from(files[0].data, 'base64')], [0, 1, 255])
  assert.deepEqual([...Buffer.from(files[1].data, 'base64')], [2, 3])
  assert.ok(files.every((file) => file.encoding === 'binary'))
})
test('J2ME stages a restore as JSON, MRP as a raw id', () => {
  const id = 'game\n槽位'
  assert.equal(pendingRestoreValue('j2me', id), JSON.stringify(id))
  assert.equal(JSON.parse(pendingRestoreValue('j2me', id)), id)
  assert.equal(pendingRestoreValue('mrp', id), id)
})
