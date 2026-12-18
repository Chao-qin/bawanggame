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

test('the library renders device-owned games instead of the remote catalogue', () => {
  const source = read('./components/Library.jsx')
  assert.doesNotMatch(source, /useServerGames/)
  assert.match(source, /kind === 'flash' \? bundledFlashWithoutCopies\(localFlash\.games\)\.concat\(localFlash\.games\) : kind === 'j2me' \? javaGames : \[\]/)
  assert.match(source, /for \(const game of local\.games\)/)
})
