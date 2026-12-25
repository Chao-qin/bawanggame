import assert from 'node:assert/strict'
import test from 'node:test'
import { markNetplayRoom, NETPLAY_KEY, netplayRoomCount, readNetplay } from './netplay-local.js'

function memory(initial = {}) {
  const values = new Map(Object.entries(initial))
  return { values, getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }
}

test('each successful room is counted, without names or addresses', () => {
  const storage = memory()
  assert.equal(netplayRoomCount(storage), 0)
  markNetplayRoom(storage, () => 100)
  const state = markNetplayRoom(storage, () => 200)
  assert.equal(state.count, 2)
  assert.equal(netplayRoomCount(storage), 2)
  assert.equal(readNetplay(storage).lastAt, 200)
  assert.deepEqual(readNetplay(storage).rooms, [100, 200])
  assert.equal(JSON.parse(storage.values.get(NETPLAY_KEY)).count, 2)
})

test('a corrupt room record reads as zero', () => {
  assert.deepEqual(readNetplay(memory({ [NETPLAY_KEY]: 'nope' })), { count: 0, lastAt: 0, rooms: [] })
})
