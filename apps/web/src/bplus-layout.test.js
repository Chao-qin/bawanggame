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

test('the profile page starts one card gap below the app bar', () => {
  const profile = rules(read('./bplus.css'), '.bplusProfile').map((rule) => declaration(rule, 'padding-top')).find(Boolean)
  // The design value in docs/superpowers/specs/2026-12-16-app-navigation-and-layout.md: content starts on the same
  // 12px rhythm as the cards, and does not stick to the app bar.
  assert.equal(profile, '12px')
})

test('search controls keep the 44px touch target everywhere', () => {
  const css = read('./bplus.css')
  for (const selector of ['.searchScopes button', '.searchRecent button', '.searchEmptyActions button', '.storeHeadSearch .storeSearchSubmit']) {
    assert.equal(rules(css, selector).map((rule) => declaration(rule, 'min-height')).find(Boolean), '44px', `${selector} must keep a 44px hit box`)
  }
})