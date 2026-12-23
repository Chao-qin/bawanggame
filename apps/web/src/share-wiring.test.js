import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const source = readFileSync(new URL('./components/Library.jsx', import.meta.url), 'utf8')

test('the library prepares a short link when a game menu opens', () => {
  assert.match(source, /import \{ copyShareLink, warmShortLink \} from '\.\.\/short-links\.js'/)
  assert.match(source, /const share = shareRoute\(game, platform\)\n\s+if \(share\) void warmShortLink\(share\)/)
})

test('sharing copies the prepared link through the one deferred clipboard write', () => {
  assert.match(source, /copyShareLink\(route, \{/)
  assert.match(source, /longUrl: absolutePlayUrl\(route\)/)
  assert.match(source, /copy: copyText,/)
  assert.match(source, /copyDeferred: copyTextDeferred,/)
})
