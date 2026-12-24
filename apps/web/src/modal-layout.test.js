import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const css = readFileSync(new URL('./mobile-ui.css', import.meta.url), 'utf8')

test('bottom sheets float centered as dialogs on PC and tablets while phones stay docked', () => {
  const start = css.lastIndexOf('/* PC / tablet: bottom sheets float as centered dialogs')
  assert.ok(start >= 0, 'floating sheet block exists')
  const block = css.slice(start)
  assert.match(block, /@media \(min-width: 768px\) and \(pointer: fine\), \(min-width: 768px\) and \(pointer: coarse\) and \(min-height: 600px\)/)
  assert.match(block, /\.adm-popup \.optionSheet \{[^}]*border-bottom: 1px solid var\(--ui-border\);/s)
  assert.match(block, /\.adm-popup-body\.adm-popup-body-position-bottom \{[^}]*top: 50%;[^}]*bottom: auto;[^}]*translate: 0 -50%;/s)
  assert.match(block, /\.adm-popup .optionSheet \{[^}]*border-radius: 22px;/s)
  assert.match(block, /\.adm-popup .runtimeSheet \{[^}]*border-radius: 22px;/s)
  assert.doesNotMatch(block, /@media \(max-width: 767px\)/)
})
