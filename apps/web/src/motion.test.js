import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import { prefersReducedMotion, REDUCED_MOTION_QUERY, scrollBehavior } from './motion.js'

const SRC = new URL('./', import.meta.url)
const MOTION_CSS = new URL('./motion.css', import.meta.url).pathname

function stylesheets(directory = SRC) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const url = new URL(entry.name + (entry.isDirectory() ? '/' : ''), directory)
    if (entry.isDirectory()) return stylesheets(url)
    return entry.name.endsWith('.css') ? [url] : []
  })
}

test('smooth scrolling follows the player reduced-motion choice', () => {
  const win = (matches) => ({ matchMedia: (query) => ({ matches: matches && query === REDUCED_MOTION_QUERY }) })
  assert.equal(prefersReducedMotion(win(true)), true)
  assert.equal(scrollBehavior(win(true)), 'auto')
  assert.equal(prefersReducedMotion(win(false)), false)
  assert.equal(scrollBehavior(win(false)), 'smooth')
  assert.equal(scrollBehavior({}), 'smooth')
})

test('component styles take every duration and easing from the motion tokens', () => {
  for (const url of stylesheets()) {
    if (url.pathname === MOTION_CSS) continue
    const css = readFileSync(url, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    for (const match of css.matchAll(/(?:transition|animation)(?:-[a-z-]+)?\s*:[^;{}]*/g)) {
      const declaration = match[0]
      assert.doesNotMatch(declaration, /\b\d*\.?\d+m?s\b/, `${url.pathname} has a literal duration: ${declaration}`)
      assert.doesNotMatch(declaration, /(?<!-)\bease(?:-in-out|-in|-out)?\b/, `${url.pathname} has a literal easing: ${declaration}`)
      assert.doesNotMatch(declaration, /\blinear\b/, `${url.pathname} has a literal easing: ${declaration}`)
      assert.doesNotMatch(declaration, /\bsteps\(/, `${url.pathname} has a literal easing: ${declaration}`)
      assert.doesNotMatch(declaration, /\bcubic-bezier\(/, `${url.pathname} has a literal easing: ${declaration}`)
    }
  }
})

// antd-mobile opens its overlays with @react-spring/web, which writes a new inline value every frame: `transform` on the
// popup body (and the sheets' bodyClassName aliases), `scale`/`opacity` on the center-popup wrap, `opacity` on the mask
// (and the maskClassName aliases). A CSS `transition`/`animation` on one of those properties re-interpolates every spring
// write, so the sheet trails the spring and creeps after it settles — the unnatural open and close. The site-wide rule:
// leave these primitives to the spring; `will-change` (a compositor layer) is fine, moving them in CSS is not. Descendants
// of a primitive are ours to animate, so only the rule's subject element is checked. The J2ME runtime stylesheets load
// into the same document and already reach `.runtimeSheet`, so they are scanned too (the token rule above stays on the app).
const SPRING_MOVE = ['adm-popup-body', 'adm-center-popup-wrap', 'runtimeSheet', 'optionSheet']
const SPRING_FADE = ['adm-mask', 'runtimeSheetMask', 'optionBackdrop']
const SPRING_PROPERTY = /(^|[\s,])(transform|scale|opacity|all)([\s,]|$)/
const J2ME_STYLES = new URL('../../../runtime/j2me/style/', import.meta.url)
const allZero = (value) => value.split(',').every((part) => parseFloat(part) === 0)

test('CSS leaves the react-spring overlay primitives to the spring', () => {
  for (const url of [...stylesheets(), ...stylesheets(J2ME_STYLES)]) {
    const css = readFileSync(url, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    for (const [, selectorList, block] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      for (const selector of selectorList.split(',')) {
        const subject = selector.replace(/:[a-z-]+\([^)]*\)/g, '').split(/[\s>+~]+/).filter(Boolean).pop() || ''
        const classes = [...subject.matchAll(/\.([\w-]+)/g)].map((m) => m[1])
        const moved = classes.some((c) => SPRING_MOVE.includes(c)) ? 'transform/scale' : null
        const faded = classes.some((c) => SPRING_FADE.includes(c)) ? 'opacity' : null
        if (!moved && !faded) continue
        for (const [, kind, suffix, raw] of block.matchAll(/(transition|animation)(-name|-property|-duration|-delay)?\s*:\s*([^;{}]+)/g)) {
          const prop = kind + (suffix ?? '')
          const value = raw.trim()
          const where = `${url.pathname} on the react-spring element "${selector.trim()}": ${prop}: ${value}`
          // animation-name defaults to `none`, so only a shorthand or -name with a real name moves the primitive.
          if (prop === 'animation' || prop === 'animation-name') {
            assert.match(value, /^none\b/, `animates${where}`)
            continue
          }
          // transition-property defaults to `all`, so a non-zero duration or delay transitions the spring's own
          // property even when the rule never names it; only an all-zero value is inert.
          if (prop === 'transition-duration' || prop === 'transition-delay') {
            assert.ok(allZero(value), `transitions (default property is all)${where}`)
            continue
          }
          // The shorthand or transition-property: flag only when it names a spring-driven property (or `all`).
          assert.doesNotMatch(value, SPRING_PROPERTY, `transitions ${moved ?? faded}${where}`)
        }
      }
    }
  }
})
