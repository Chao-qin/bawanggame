import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')

test('the list count sits with the title, not inside the action cluster', () => {
  // The count used to be the first child of .listHeadingSide, where it read as part of the buttons and crowded them.
  const source = read('./components/ListView.jsx')
  assert.match(source, /className="listHeadingTitle"><h2>\{title\}<\/h2>\{count &&/)
  assert.equal(source.includes('listHeadingSide">{count'), false)
})

test('the lobby header no longer carries the shortcut action group', () => {
  const source = read('./App.jsx')
  assert.equal(source.includes('className="headerActions"'), false)
  assert.equal(source.includes('<DownloadAppButton />'), false)
  assert.equal(source.includes('<ThemeMenu '), false)
  assert.equal(source.includes('<NoticeCenter '), false)
})
