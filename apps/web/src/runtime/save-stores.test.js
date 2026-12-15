import assert from 'node:assert/strict'
import test from 'node:test'
import { pendingRestoreValue } from './save-stores.js'

test('J2ME stages a restore as JSON, MRP as a raw id', () => {
  const id = 'game\n槽位'
  assert.equal(pendingRestoreValue('j2me', id), JSON.stringify(id))
  assert.equal(JSON.parse(pendingRestoreValue('j2me', id)), id)
  assert.equal(pendingRestoreValue('mrp', id), id)
})
