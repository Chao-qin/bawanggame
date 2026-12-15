import assert from 'node:assert/strict'
import test from 'node:test'
import { cleanReleaseText } from './release-notes.js'

test('Markdown headings, bullets and emphasis become readable text', () => {
  const text = cleanReleaseText('## What\'s Changed\n* **fix(web):** speed by @a in https://github.com/o/r/pull/152\n* chore: bump')
  assert.equal(text, 'What\'s Changed\n• fix(web): speed by @a in #152\n• chore: bump')
})

test('inline links keep their label and tracker URLs are dropped', () => {
  const text = cleanReleaseText('[查看说明](https://example.com/a) https://github.com/o/r/compare/v1...v2')
  assert.equal(text, '查看说明 v1 → v2')
})

test('empty input and noise do not leave blank shells', () => {
  assert.equal(cleanReleaseText(''), '')
  assert.equal(cleanReleaseText('**Full Changelog**: https://github.com/o/r/compare/v1...v2'), 'Full Changelog: v1 → v2')
  assert.equal(cleanReleaseText('   \n\n  '), '')
})