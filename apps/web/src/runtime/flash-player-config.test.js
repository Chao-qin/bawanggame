import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const source = readFileSync(new URL('./FlashPlayer.jsx', import.meta.url), 'utf8')

test('Flash uses device font rendering instead of replacing every SWF font slot', () => {
  assert.match(source, /deviceFontRenderer:\s*'canvas'/)
  assert.doesNotMatch(source, /defaultFonts:/)
  assert.doesNotMatch(source, /fontSources:/)
})
