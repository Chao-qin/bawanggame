import { flashFontOptions } from './flash-fonts.js'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const source = readFileSync(new URL('./FlashPlayer.jsx', import.meta.url), 'utf8')

test('Flash uses device font rendering instead of replacing every SWF font slot', () => {
  assert.match(source, /deviceFontRenderer:\s*'canvas'/)
  assert.doesNotMatch(source, /defaultFonts:/)
  assert.doesNotMatch(source, /fontSources:/)
})

test('only the verified 魔域 2.3 SWF uses compact Chinese metrics', () => {
  assert.match(source, /\.\.\.flashFontOptions\(record\.sha256\)/)
  assert.deepEqual(flashFontOptions(), {})
  assert.deepEqual(flashFontOptions('0'.repeat(64)), {})
  const options = flashFontOptions('37a18f01da531639810eeaddf4c8214513a02a983ac920a29652487a93566bdd')
  assert.equal(options.deviceFontRenderer, 'embedded')
  assert.deepEqual(options.defaultFonts, { sans: ['Noto Sans SC'] })
  assert.match(options.fontSources[0], /^\/ruffle\/fonts\/compact-sc\.otf\?v=.+/)
})
