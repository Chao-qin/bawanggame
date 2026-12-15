import assert from 'node:assert/strict'
import test from 'node:test'
import { ACHIEVEMENTS, ACHIEVEMENTS_KEY, evaluateAchievements, readUnlocks, recordUnlocks, unlockedCount } from './achievements.js'

function memory(initial = {}) {
  const values = new Map(Object.entries(initial))
  return { values, getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }
}

test('progress comes from the real metric and never exceeds what happened', () => {
  const list = evaluateAchievements({ unique: 2, saves: 3, platforms: 1 })
  assert.equal(list.find((item) => item.id === 'first-play').reached, true)
  assert.equal(list.find((item) => item.id === 'five-games').reached, false)
  assert.equal(list.find((item) => item.id === 'five-games').value, 2)
  assert.equal(list.find((item) => item.id === 'five-saves').value, 3)
  assert.equal(list.length, ACHIEVEMENTS.length)
})

test('unlocks are recorded once and only new ones are announced', () => {
  const storage = memory()
  const first = recordUnlocks(evaluateAchievements({ unique: 1 }), storage, () => 100)
  assert.deepEqual(first.map((item) => item.id), ['first-play'])
  assert.equal(unlockedCount(storage), 1)
  const second = recordUnlocks(evaluateAchievements({ unique: 1 }), storage, () => 200)
  assert.deepEqual(second, [])
  assert.equal(readUnlocks(storage)['first-play'], 100)
})

test('a corrupt unlock store starts empty', () => {
  const storage = memory({ [ACHIEVEMENTS_KEY]: 'nope' })
  assert.deepEqual(readUnlocks(storage), {})
  assert.equal(unlockedCount(storage), 0)
})