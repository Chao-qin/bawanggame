import assert from 'node:assert/strict'
import test from 'node:test'
import { challengeForWeek, evaluateWeekly, recordWeeklyDone, weekEnd, weekKey, weekStart, weekStats, weeklyStreak, WEEKLY_KEY } from './weekly-challenge.js'

function memory(initial = {}) {
  const values = new Map(Object.entries(initial))
  return { values, getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }
}

const monday = new Date(2026, 11, 14, 9, 0, 0) // Mon 14 Dec 2026
const sunday = new Date(2026, 11, 20, 23, 0, 0)

test('the week starts Monday and ends the next Monday', () => {
  assert.equal(weekStart(monday).getDay(), 1)
  assert.equal(weekStart(sunday).getDate(), 14)
  assert.equal(weekEnd(monday).getDate(), 21)
  assert.match(weekKey(monday), /^2026-W\d\d$/)
  assert.equal(weekKey(monday), weekKey(sunday))
})

test('the challenge is stable inside a week and counts only this week', () => {
  assert.equal(challengeForWeek(monday).id, challengeForWeek(sunday).id)
  const stats = weekStats({
    plays: [{ created_at: monday.getTime() + 1000 }, { created_at: monday.getTime() - 8 * 86400000 }],
    saves: [{ at: monday.getTime() + 2000 }],
    favorites: [],
    notes: [{ at: monday.getTime() + 3000 }],
  }, monday)
  assert.equal(stats.games, 1)
  assert.equal(stats.saves, 1)
  assert.equal(stats.notes, 1)
  assert.equal(stats.favorites, 0)
})

test('completion is recorded once per week and builds a streak', () => {
  const storage = memory()
  const here = weekKey(monday)
  assert.equal(recordWeeklyDone(here, storage, () => 10), true)
  assert.equal(recordWeeklyDone(here, storage, () => 20), false)
  assert.equal(weeklyStreak(storage, monday), 1)
  const previous = weekKey(new Date(monday.getTime() - 7 * 86400000))
  recordWeeklyDone(previous, storage)
  assert.equal(weeklyStreak(storage, monday), 2)
  assert.deepEqual(Object.keys(JSON.parse(storage.values.get(WEEKLY_KEY))).sort(), [previous, here].sort())
})

test('evaluation reports the chosen challenge progress', () => {
  const result = evaluateWeekly(monday, { games: 5, saves: 5, favorites: 5, notes: 5 })
  assert.equal(result.reached, true)
  assert.equal(result.value, 5)
})