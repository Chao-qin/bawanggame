import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'

// Static side of docs/app-interaction-contract.md. Behavioural rules are checked by
// `pnpm verify:app-contract` against a running server.
const SRC = new URL('./', import.meta.url)
const UNO_CONFIG = new URL('../uno.config.js', import.meta.url)

function files(directory = SRC) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const url = new URL(entry.name + (entry.isDirectory() ? '/' : ''), directory)
    return entry.isDirectory() ? files(url) : [url]
  })
}

const isCss = (url) => url.pathname.endsWith('.css')
const isTest = (url) => url.pathname.endsWith('.test.js')

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '')
}

/** Each `@media (hover: hover) and (pointer: fine)` block as [start, end] in the stripped stylesheet. */
function hoverRanges(css) {
  const ranges = []
  for (const match of css.matchAll(/@media\s*\(hover:\s*hover\)[^{]*\(pointer:\s*fine\)[^{]*\{/g)) {
    let depth = 1
    let at = match.index + match[0].length
    while (at < css.length && depth) {
      if (css[at] === '{') depth += 1
      else if (css[at] === '}') depth -= 1
      at += 1
    }
    ranges.push([match.index, at])
  }
  return ranges
}

test('every hover rule is scoped to a pointer that can hover', () => {
  for (const url of files().filter(isCss)) {
    const css = stripComments(readFileSync(url, 'utf8'))
    const ranges = hoverRanges(css)
    for (const match of css.matchAll(/:hover\b/g)) {
      assert.ok(
        ranges.some(([start, end]) => match.index > start && match.index < end),
        `${url.pathname}: :hover at ${match.index} is outside @media (hover: hover) and (pointer: fine)`,
      )
    }
  }
  assert.doesNotMatch(readFileSync(UNO_CONFIG, 'utf8'), /\bhover:/, 'uno.config.js must not generate an unguarded hover utility')
})

test('reduced motion has one owner', () => {
  for (const url of files()) {
    if (isTest(url)) continue
    if (url.pathname.endsWith('/motion.css') || url.pathname.endsWith('/motion.js')) continue
    if (!/\.(?:css|js|jsx)$/.test(url.pathname)) continue
    assert.doesNotMatch(
      readFileSync(url, 'utf8'),
      /prefers-reduced-motion/,
      `${url.pathname}: use the motion tokens in motion.css or scrollBehavior() from motion.js instead`,
    )
  }
})
