import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { flashFontOptions } from './flash-fonts.js'

test('Flash uses compact device metrics only for the sans fallback', () => {
  const options = flashFontOptions()
  assert.equal(options.deviceFontRenderer, 'embedded')
  assert.deepEqual(options.defaultFonts, { sans: ['Noto Sans SC'] })
  assert.equal(options.fontSources.length, 1)
  assert.match(options.fontSources[0], /^\/ruffle\/fonts\/compact-sc\.otf\?v=.+/)
})

test('bundled and imported movies share the player font configuration', () => {
  const source = readFileSync(new URL('./FlashPlayer.jsx', import.meta.url), 'utf8')
  assert.match(source, /preferredRenderer: 'canvas'[^}]*\.\.\.flashFontOptions\(\)/)
  assert.doesNotMatch(source, /record\.sha256|deviceFontRenderer:/)
})
