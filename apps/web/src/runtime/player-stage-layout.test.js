import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const css = readFileSync(fileURLToPath(new URL('../mobile-ui.css', import.meta.url)), 'utf8')

test('the landscape stage keeps the full player instead of reserving a toolbar row', () => {
  assert.match(css, /body\.viewport-landscape \.player \.playerStage \{\s*inset: var\(--safe-area-top, 0px\)/)
  assert.doesNotMatch(css, /body\.viewport-landscape[^{]*\.player \.playerStage \{[^}]*runtime-toolbar-row/)
})

test('the landscape toolbar floats as a translucent blurred bar', () => {
  assert.match(css, /background: color-mix\(in srgb, var\(--ui-surface\) 52%, transparent\)/)
  assert.match(css, /-webkit-backdrop-filter: blur\(18px\) saturate\(150%\)/)
  assert.match(css, /backdrop-filter: blur\(18px\) saturate\(150%\)/)
})