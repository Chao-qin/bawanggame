import assert from 'node:assert/strict'
import test from 'node:test'
import { DAILY_KEY, dailyCompletedDays, dailyStreak, dateKey, ensureDaily, gameDayKey, markDailyComplete, pickForDay, readDaily, replaceDaily } from './daily.js'

function memory(initial = {}) {
  const values = new Map(Object.entries(initial))
  return { values, getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }
}

const games = [
  { kind: 'j2me', file: 'a.jar', name: '甲', local: false },
  { kind: 'flash', file: 'b.swf', name: '乙', local: true },
  { kind: 'libretro', file: 'c.nes', name: '丙', local: false },
]
const day = new Date(2026, 11, 15, 10, 0, 0)

test('the same day and catalogue give the same pick, a new day picks again', () => {
  const storage = memory()
  const first = ensureDaily(games, day, storage)
  const again = ensureDaily(games, day, storage)
  assert.equal(first.pickedKey, again.pickedKey)
  assert.equal(first.dateKey, '2026-12-15')
  assert.ok(games.some((game) => gameDayKey(game) === first.pickedKey))
  const next = ensureDaily(games, new Date(2026, 11, 16, 8, 0, 0), storage)
  assert.equal(next.dateKey, '2026-12-16')
  assert.equal(next.completedAt, 0)
})

test('one replacement per day and never the same game', () => {
  const storage = memory()
  const first = ensureDaily(games, day, storage)
  const replaced = replaceDaily(games, day, storage)
  assert.equal(replaced.ok, true)
  assert.notEqual(replaced.state.pickedKey, first.pickedKey)
  assert.equal(replaced.state.offset, 1)
  assert.equal(replaceDaily(games, day, storage).ok, false)
  assert.equal(replaceDaily([games[0]], day, storage).ok, false)
})

test('completion is once a day and the streak only grows from yesterday', () => {
  const storage = memory()
  ensureDaily(games, day, storage)
  const first = markDailyComplete(day, storage, () => 100)
  assert.equal(first.completed, true)
  assert.equal(first.state.streak, 1)
  assert.equal(first.state.completedAt, 100)
  assert.equal(markDailyComplete(day, storage, () => 200).completed, false)
  ensureDaily(games, new Date(2026, 11, 16, 9, 0, 0), storage)
  const second = markDailyComplete(new Date(2026, 11, 16, 9, 0, 0), storage, () => 300)
  assert.equal(second.state.streak, 2)
  ensureDaily(games, new Date(2026, 11, 18, 9, 0, 0), storage)
  const broken = markDailyComplete(new Date(2026, 11, 18, 9, 0, 0), storage, () => 400)
  assert.equal(broken.state.streak, 1)
  assert.equal(dailyCompletedDays(storage), 3)
})

test("today's pick stays frozen even when the catalogue has not listed it yet", () => {
  const storage = memory({ [DAILY_KEY]: JSON.stringify({ dateKey: dateKey(day), pickedKey: 'j2me:server:gone.jar', pickedGame: { kind: 'j2me', file: 'gone.jar', name: '旧游戏', local: false }, completedAt: 1, streak: 4, lastCompletedDate: '2026-12-01', history: [] }) })
  const state = ensureDaily(games, day, storage)
  assert.equal(state.pickedKey, 'j2me:server:gone.jar')
  assert.equal(state.completedAt, 1)
  assert.equal(dailyStreak(storage, day), 0)
  assert.equal(pickForDay([], 'x'), null)
})