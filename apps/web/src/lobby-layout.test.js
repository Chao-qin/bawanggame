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

test('the library lists server-backed platform games and merges Java device installs', () => {
  const source = read('./components/Library.jsx')
  assert.match(source, /useServerGames\(serverKind\)/)
  assert.match(source, /kind === 'j2me' \|\| kind === 'maopao' \|\| kind === 'html5' \|\| kind === 'libretro'/)
  assert.match(source, /kind === 'flash' \? bundledFlashWithoutCopies\(localFlash\.games\)\.concat\(localFlash\.games\)/)
  assert.match(source, /serverKind \? server\.games : \[\]/)
  assert.match(source, /for \(const game of \[\.\.\.local\.games, \.\.\.\(kind === 'libretro' \? localRoms\.games : \[\]\), \.\.\.server\.games\]\)/)
  assert.match(source, /const historySources = useMemo\(\(\) => \{[\s\S]*for \(const game of \[\.\.\.local\.games, \.\.\.\(kind === 'libretro' \? localRoms\.games : \[\]\), \.\.\.server\.games\]\)/)
})
