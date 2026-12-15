import assert from 'node:assert/strict'
import test from 'node:test'
import { dismissInstallGuide, INSTALL_GUIDE_KEY, readInstallDismissed, shouldShowInstallGuide } from './install-guide.js'

function memory(initial = {}) {
  const values = new Map(Object.entries(initial))
  return { values, getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }
}

test('the card only shows to a browser that has not dismissed it', () => {
  assert.equal(shouldShowInstallGuide(), true)
  assert.equal(shouldShowInstallGuide({ embedded: true }), false)
  assert.equal(shouldShowInstallGuide({ standalone: true }), false)
  assert.equal(shouldShowInstallGuide({ dismissed: true }), false)
})

test('"do not show again" persists', () => {
  const storage = memory()
  assert.equal(readInstallDismissed(storage), false)
  dismissInstallGuide(storage)
  assert.equal(storage.values.get(INSTALL_GUIDE_KEY), 'dismissed')
  assert.equal(readInstallDismissed(storage), true)
  assert.equal(readInstallDismissed({ getItem: () => { throw new Error('blocked') } }), false)
})