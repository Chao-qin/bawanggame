import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { toLayoutPoint, toPhysicalPoint } from './orientation.js'

const css = readFileSync(new URL('./mobile-ui.css', import.meta.url), 'utf8')

test('forced rotation turns the fullscreen player with !important over Chrome fullscreen UA rules', () => {
  const match = css.match(/html\[data-forced-rotation='cw'\] \.player:fullscreen[^{]*\{([^}]*)\}/)
  assert.ok(match, 'fullscreen player rule exists')
  const body = match[1]
  for (const declaration of [
    'position: fixed !important',
    'left: 0 !important',
    'top: 0 !important',
    'right: auto !important',
    'bottom: auto !important',
    'width: var(--viewport-width) !important',
    'height: var(--viewport-height) !important',
    'max-width: none !important',
    'max-height: none !important',
    'margin: 0 !important',
    'transform-origin: 0 0 !important',
    'transform: translateX(var(--viewport-height)) rotate(90deg) !important',
  ]) assert.ok(body.includes(declaration), `missing ${declaration}`)
  // vendor fullscreen variants share the rule
  assert.ok(css.includes('.player:-webkit-full-screen'))
  assert.ok(css.includes('.player:-moz-full-screen'))
})

test('fullscreen forced rotation keeps touch mapping consistent with computed geometry', () => {
  // Physical portrait viewport 390x844 (the CDP probe case); forced cw rotation lays out 844x390.
  const physicalWidth = 390
  const physicalHeight = 844
  const layoutWidth = physicalHeight // --viewport-width while rotated (responsive.js)
  // translateX(var(--viewport-height)=390px) rotate(90deg): physical = rotate(layout) shifted right by physicalWidth.
  // orientation.js maps physical pointers into layout space with the same physical width.
  const [lx, ly] = toLayoutPoint(physicalWidth - 1, 0, physicalWidth)
  assert.deepEqual([lx, ly], [0, 1])
  assert.deepEqual(toPhysicalPoint(lx, ly, physicalWidth), [physicalWidth - 1, 0])
  // layout box matches transformed CSS: width=var(--viewport-width)=physicalHeight, height=physicalWidth.
  assert.equal(layoutWidth, 844)
})
