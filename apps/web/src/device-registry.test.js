import assert from 'node:assert/strict'
import test from 'node:test'
import { CURRENT_DEVICE_KEY, DEVICES_KEY, maskSyncCode, readDevices, registerDevice, removeDevice } from './device-registry.js'

function memory(initial = {}) {
  const values = new Map(Object.entries(initial))
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  }
}

test('a device is recorded once and later visits only move its last-seen time', () => {
  const storage = memory()
  const first = registerDevice({ storage, name: '桌面浏览器', now: () => 100 })
  const second = registerDevice({ storage, name: '桌面浏览器', now: () => 200 })
  assert.equal(first.id, second.id)
  assert.equal(readDevices(storage).length, 1)
  assert.equal(readDevices(storage)[0].firstSeenAt, 100)
  assert.equal(readDevices(storage)[0].lastSeenAt, 200)
  assert.equal(storage.getItem(CURRENT_DEVICE_KEY), first.id)
})

test('removing the record does not touch other records and lets the next visit register again', () => {
  const storage = memory()
  const one = registerDevice({ storage, name: '手机浏览器', now: () => 100 })
  removeDevice(one.id, storage)
  assert.deepEqual(readDevices(storage), [])
  assert.equal(storage.getItem(CURRENT_DEVICE_KEY), null)
  const again = registerDevice({ storage, name: '手机浏览器', now: () => 300 })
  assert.notEqual(again.id, one.id)
  assert.equal(readDevices(storage).length, 1)
})

test('a corrupt device list reads as empty', () => {
  const storage = memory({ [DEVICES_KEY]: '{oops' })
  assert.deepEqual(readDevices(storage), [])
})

test('the sync code mask keeps both ends and hides the middle', () => {
  assert.equal(maskSyncCode('ABCD-EFGH-JKLM-NOPQ-RSTV-WXYZ'), 'ABCD •••• WXYZ')
  assert.equal(maskSyncCode(''), '')
})