import assert from 'node:assert/strict'
import test from 'node:test'
import { buildAnnualReport } from './annual.js'

const at = (year) => new Date(`${year}-06-01T10:00:00Z`).getTime()

test('totals, platforms and top games come from the stored plays', () => {
  const report = buildAnnualReport([
    { kind: 'j2me', file: 'a', name: '甲', count: 3, created_at: at(2026) },
    { kind: 'flash', file: 'b', name: '乙', count: 1, created_at: at(2026) },
    { kind: 'local-revival', file: 'c', name: '丙', count: 2, created_at: at(2025) },
  ], [{ platform: 'j2me' }, { platform: 'flash' }], 2026)
  assert.equal(report.opens, 6)
  assert.equal(report.unique, 3)
  assert.equal(report.yearUnique, 2)
  assert.equal(report.saves, 2)
  assert.deepEqual(report.top.map((item) => item.name), ['甲', '丙', '乙'])
  assert.deepEqual(report.platforms, [{ kind: 'j2me', count: 3 }, { kind: 'maopao', count: 2 }, { kind: 'flash', count: 1 }])
  assert.equal(report.latestAt, at(2026))
})

test('no plays is an empty report, not an invented one', () => {
  const report = buildAnnualReport([], [], 2026)
  assert.equal(report.empty, true)
  assert.equal(report.opens, 0)
  assert.deepEqual(report.top, [])
  assert.equal(report.latestAt, 0)
})