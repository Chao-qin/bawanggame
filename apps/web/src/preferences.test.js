import assert from 'node:assert/strict'
import test from 'node:test'
import { applyPreferences, DENSITY_KEY, MOTION_KEY, readDensity, readMotion, writeDensity, writeMotion } from './preferences.js'

function window(initial = {}) {
  const values = new Map(Object.entries(initial))
  const root = { dataset: {} }
  return {
    root,
    localStorage: { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) },
    document: { documentElement: root },
  }
}

test('density and motion default safely and reject unknown values', () => {
  const win = window({ [DENSITY_KEY]: 'huge', [MOTION_KEY]: 'wild' })
  assert.equal(readDensity(win), 'comfortable')
  assert.equal(readMotion(win), 'standard')
})

test('density and motion apply to the document and persist', () => {
  const win = window()
  assert.equal(writeDensity('compact', win), 'compact')
  assert.equal(writeMotion('reduce', win), 'reduce')
  assert.equal(win.root.dataset.density, 'compact')
  assert.equal(win.root.dataset.motion, 'reduce')
  assert.equal(win.localStorage.getItem(DENSITY_KEY), 'compact')
  assert.equal(win.localStorage.getItem(MOTION_KEY), 'reduce')
  applyPreferences(win)
  assert.equal(win.root.dataset.density, 'compact')
  assert.equal(win.root.dataset.motion, 'reduce')
})
