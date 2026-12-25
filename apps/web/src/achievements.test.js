import assert from 'node:assert/strict'
import test from 'node:test'
import { achievementValueText, ACHIEVEMENTS, ACHIEVEMENTS_KEY, evaluateAchievements, readUnlocks, recordUnlocks, unlockedCount } from './achievements.js'

function memory(initial = {}) {
  const values = new Map(Object.entries(initial))
  return { values, getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }
}

test('the first nine achievements follow the blueprint metrics', () => {
  assert.deepEqual(ACHIEVEMENTS.map((item) => item.id), ['first-play', 'ten-hours', 'save-24', 'four-platforms', 'night-owl', 'collector-10', 'netplay-one', 'streak-7', 'finisher'])
  const list = evaluateAchievements({ unique: 1, playMs: 10 * 60 * 60 * 1000, saves: 24, platforms10: 4, nightMs: 30 * 60 * 1000, favorites: 10, netplayRooms: 1, dailyStreak: 7 })
  assert.equal(list.filter((item) => item.reached).length, 8)
  assert.equal(list.find((item) => item.id === 'finisher').reached, false)
  assert.equal(list.find((item) => item.id === 'ten-hours').value, 36_000_000)
})

test('unlocks are recorded once and only new ones are announced', () => {
  const storage = memory()
  const first = recordUnlocks(evaluateAchievements({ unique: 1 }), storage, () => 100)
  assert.deepEqual(first.map((item) => item.id), ['first-play'])
  assert.equal(unlockedCount(storage), 1)
  assert.deepEqual(recordUnlocks(evaluateAchievements({ unique: 1 }), storage, () => 200), [])
  assert.equal(readUnlocks(storage)['first-play'], 100)
})

test('time achievements read as time, counts read as progress', () => {
  assert.equal(achievementValueText({ value: 0, goal: 36_000_000, format: 'time' }), '0 分钟')
  assert.equal(achievementValueText({ value: 36_000_000, goal: 36_000_000, format: 'time' }), '10.0 小时')
  assert.equal(achievementValueText({ value: 3, goal: 24, format: 'count' }), '3/24')
  assert.equal(achievementValueText({ value: 99, goal: 24, format: 'count' }), '24/24')
})

test('a corrupt unlock store starts empty', () => {
  const storage = memory({ [ACHIEVEMENTS_KEY]: 'nope' })
  assert.deepEqual(readUnlocks(storage), {})
  assert.equal(unlockedCount(storage), 0)
})