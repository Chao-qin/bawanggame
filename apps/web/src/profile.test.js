import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULT_PROFILE, NAME_MAX, normalizeName, normalizeProfile, PROFILE_KEY, readProfile, writeProfile } from './profile.js'

function storage(initial = {}) {
  const values = new Map(Object.entries(initial))
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), values }
}

test('a missing or corrupt profile reads as the guest profile', () => {
  assert.deepEqual(readProfile(storage()), DEFAULT_PROFILE)
  assert.deepEqual(readProfile(storage({ [PROFILE_KEY]: '{not json' })), DEFAULT_PROFILE)
})

test('names are trimmed, collapse whitespace and are capped', () => {
  assert.equal(normalizeName('  小  朝 '), '小 朝')
  assert.equal(normalizeName('  '), '')
  assert.equal(Array.from(normalizeName('一'.repeat(40))).length, NAME_MAX)
})

test('an empty name still saves the guest name, never an empty profile', () => {
  const store = storage()
  assert.deepEqual(writeProfile({ name: '   ', avatar: 'nope' }, store), DEFAULT_PROFILE)
  assert.deepEqual(readProfile(store), DEFAULT_PROFILE)
})

test('a saved profile keeps its name and avatar', () => {
  const store = storage()
  writeProfile({ name: '阿潮', avatar: 'rose' }, store)
  assert.deepEqual(readProfile(store), { name: '阿潮', avatar: 'rose' })
  assert.deepEqual(JSON.parse(store.values.get(PROFILE_KEY)), { name: '阿潮', avatar: 'rose' })
})