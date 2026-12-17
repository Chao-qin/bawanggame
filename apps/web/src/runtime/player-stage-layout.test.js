import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const css = readFileSync(fileURLToPath(new URL('../mobile-ui.css', import.meta.url)), 'utf8')

test('the expanded landscape toolbar keeps its row above the stage', () => {
  assert.match(css, /body\.viewport-landscape \.player \.playerStage \{\s*inset: var\(--safe-area-top, 0px\)/)
  assert.match(css, /@media \(min-width: 768px\) \{\s*body\.viewport-landscape:not\(\.fullscreen-active\) \.player \.playerStage \{ top: var\(--runtime-toolbar-row\); \}/)
})

test('a collapsed landscape toolbar gives its row back to the stage', () => {
  assert.match(css, /body\.viewport-landscape:not\(\.fullscreen-active\) \.player\.runtimePlayerToolbarCollapsed \.playerStage \{ top: var\(--safe-area-top, 0px\); \}/)
})