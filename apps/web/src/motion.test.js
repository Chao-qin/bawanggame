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
