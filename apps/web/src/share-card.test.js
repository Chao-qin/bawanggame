import assert from 'node:assert/strict'
import test from 'node:test'
import { buildAnnualCard, buildDailyCard, buildStatsCard, buildWeeklyCard } from './share-card.js'

test('the annual card repeats the report, including an empty year', () => {
  const card = buildAnnualCard({ year: 2026, opens: 8, unique: 3, saves: 1, top: [{ name: '甲', count: 5 }, { name: '乙', count: 2 }] })
  assert.equal(card.title, '2026')
  assert.deepEqual(card.stats.map((item) => item.value), ['8', '3', '1'])
  assert.deepEqual(card.lines, ['甲 · 5 次', '乙 · 2 次'])
  const empty = buildAnnualCard({ year: 2025, empty: true })
  assert.match(empty.subtitle, /没有打开过/)
  assert.deepEqual(empty.lines, [])
})

test('a stats card says where the numbers come from', () => {
  const card = buildStatsCard({ opens: 2, unique: 1, saves: 0, top: [{ name: '甲', count: 2 }] })
  assert.equal(card.title, '我的游戏足迹')
  assert.equal(card.stats[0].value, '2')
  assert.match(card.footnote, /本机/)
})

test('a challenge card never shows more progress than the goal', () => {
  const card = buildWeeklyCard({ key: '2026-W51', title: '本周开两局', desc: '打开 2 款', value: 5, goal: 2, reached: true })
  assert.equal(card.stats[0].value, '2/2')
  assert.deepEqual(card.lines, ['本周已完成'])
})
test('the daily card says whether today is done and how long the streak is', () => {
  const card = buildDailyCard({ date: '2026-12-15', game: { name: '甲', kind: 'j2me' }, streak: 3, completed: true })
  assert.equal(card.title, '甲')
  assert.match(card.subtitle, /连续 3 天/)
  assert.equal(card.stats[0].value, '3')
  const pending = buildDailyCard({ date: '2026-12-15', game: { name: '甲' }, streak: 0 })
  assert.match(pending.subtitle, /10 分钟/)
})
