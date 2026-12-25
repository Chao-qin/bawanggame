import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')

test('direct-play carries a store cover into the installed record and heals existing records', () => {
  const direct = read('./direct-play.js')
  assert.match(direct, /async function flashStoreCover\(code, name\)/)
  assert.match(direct, /const cover = detail\.coverUrl \|\| catalogCover \|\| await flashStoreCover\(code, detail\.name \|\| game\.name\)/)
  assert.match(direct, /detail\.coverUrl = cover/)
  assert.match(direct, /addFromUrl\(downloadUrl, \{ name: detail\.name, artwork: await fetchArtwork\(cover\)\.catch\(\(\) => undefined\), coverUrl: cover \}, fetchBlob\)/)
  assert.match(direct, /ensureFlashArtwork\(installed, cover\)/)
})

test('local flash records keep their catalogue cover and heal missing artwork when the library loads', () => {
  const local = read('./localFlash.js')
  const lobby = read('./lobby-data.js')
  assert.match(local, /coverUrl = ''/)
  assert.match(local, /coverUrl: normalizeText\(coverUrl, '', 400\)/)
  assert.match(lobby, /async function healFlashArtwork\(record\)/)
  assert.match(lobby, /fillArtwork\(record\.id, artwork\)/)
  assert.match(lobby, /records\.filter\(\(record\) => !validArtwork\(record\.artwork\)/)
  assert.match(read('./game-install.js'), /coverUrl: coverUrl \|\| ''/)
})
