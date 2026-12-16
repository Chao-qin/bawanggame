import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')

const declaration = (declarations, property) => (declarations.match(new RegExp(`${property}\\s*:\\s*([^;]+)`)) || [])[1]?.trim()
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Every rule of one selector, in file order. */
const rules = (css, selector) => [...css.matchAll(new RegExp(`${escape(selector)}\\s*\\{([^}]*)\\}`, 'g'))].map((match) => match[1])

test('the store card button centres its label inside its own touch box', () => {
  const css = read('./bplus.css')
  // The compact CTA is a pill of its own size: without centring, the label sits at the top of the box.
  const pill = rules(css, '.storeGrid .storeCard .downloadButton').find((rule) => /border-radius:\s*999px/.test(rule))
  assert.ok(pill, 'missing the compact store CTA rule')
  assert.equal(declaration(pill, 'display'), 'inline-flex')
  assert.equal(declaration(pill, 'align-items'), 'center')
  assert.equal(declaration(pill, 'justify-content'), 'center')
  assert.equal(declaration(pill, 'line-height'), '1')
  // A tap target, not a 32px chip.
  assert.equal(rules(css, '.storeGrid .storeCard .downloadButton').map((rule) => declaration(rule, 'min-height')).find(Boolean), '44px')
})

test('the profile page starts at the same distance as the cards inside it', () => {
  const bplus = read('./bplus.css')
  const settings = read('./components/settings-page.css')
  const profile = rules(bplus, '.bplusProfile').map((rule) => declaration(rule, 'padding-top')).find(Boolean)
  const gap = declaration(rules(settings, '.settingsPage')[0], 'gap')
  assert.equal(profile, gap, 'the page inset and the gap between its cards must be one value')
})