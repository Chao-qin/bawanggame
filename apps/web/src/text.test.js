import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Text } from './components/Text.js'

const css = readFileSync(new URL('./mobile-ui.css', import.meta.url), 'utf8')
const html = (props, children = '文字') => renderToStaticMarkup(createElement(Text, props, children))

test('defaults to a span with the body token and default tone', () => {
  assert.equal(html(), '<span class="uiText uiText--body uiText--tone-default">文字</span>')
})

test('keeps semantics with as while using the visual size variant', () => {
  assert.match(html({ as: 'h2', size: 'title' }), /^<h2 class="uiText uiText--title uiText--tone-default">/)
  assert.match(html({ as: 'a', href: '/x' }), /^<a href="\/x" class="uiText uiText--body uiText--tone-default">/)
})

test('maps tone, weight, alignment and numeric without page-level styles', () => {
  const markup = html({ size: 'meta', tone: 'muted', weight: 700, align: 'center', numeric: true })
  assert.match(markup, /uiText--meta/)
  assert.match(markup, /uiText--tone-muted/)
  assert.match(markup, /uiText--w700/)
  assert.match(markup, /uiText--align-center/)
  assert.match(markup, /uiText--numeric/)
})

test('accepts the documented string weight as well as a number', () => {
  assert.match(html({ weight: '500' }), /uiText--w500/)
  assert.match(html({ weight: 500 }), /uiText--w500/)
  assert.doesNotMatch(html({ weight: 'heavy' }), /uiText--w/)
})

test('truncate and multi-line clamp are separate paths', () => {
  const one = html({ truncate: true, title: '完整文字' })
  assert.match(one, /uiText--truncate/)
  assert.doesNotMatch(one, /uiText--lines/)

  const two = renderToStaticMarkup(createElement(Text, { lines: 2, title: '完整文字' }, '一段很长的文字'))
  assert.match(two, /uiText--lines/)
  assert.match(two, /-webkit-line-clamp:2(;|")/)
  assert.match(two, /line-clamp:2(;|")/)
  assert.doesNotMatch(two, /uiText--truncate/)
})

test('normalises lines and lets an explicit count win over truncate', () => {
  assert.match(html({ lines: '2', title: '两行' }), /uiText--lines/)
  assert.match(html({ lines: '2', title: '两行' }), /-webkit-line-clamp:2(;|")/)
  assert.doesNotMatch(html({ lines: -1 }), /uiText--lines/)
  assert.doesNotMatch(html({ lines: 0 }), /uiText--lines/)
  assert.doesNotMatch(html({ lines: 'two' }), /uiText--lines/)

  const both = html({ truncate: true, lines: 3, title: '三行' })
  assert.match(both, /uiText--lines/)
  assert.doesNotMatch(both, /uiText--truncate/)
})

test('truncate blockifies the default span so ellipsis can apply', () => {
  assert.match(html({ truncate: true, title: '完整文字' }), /uiText--truncate/)
  assert.match(css, /\.uiText--truncate \{[^}]*display: block;/)
  assert.match(css, /\.uiText--lines \{[^}]*display: -webkit-box;/)
})

test('passes through rest props and merges className without dropping defaults', () => {
  const markup = html({ id: 'x', title: '完整标题', className: 'custom', 'data-testid': 't' })
  assert.match(markup, /id="x"/)
  assert.match(markup, /title="完整标题"/)
  assert.match(markup, /class="uiText uiText--body uiText--tone-default custom"/)
  assert.match(markup, /data-testid="t"/)
})

test('invalid variants fall back to body/default instead of emitting arbitrary classes', () => {
  const markup = html({ size: 'huge', tone: 'rainbow', weight: 123, align: 'left' })
  assert.match(markup, /uiText--body/)
  assert.match(markup, /uiText--tone-default/)
  assert.doesNotMatch(markup, /huge|rainbow|w123|align-left/)
})

test('selectable opts out of the app-wide no-selection contract', () => {
  assert.match(html({ selectable: true }), /uiText--selectable/)
})

test('warns when truncation hides text without a full-value label', () => {
  const warnings = []
  const original = console.warn
  console.warn = (...args) => warnings.push(args.join(' '))
  try {
    html({ truncate: true })
    html({ lines: 2 })
    html({ truncate: true, title: '完整文字' })
  } finally {
    console.warn = original
  }
  assert.equal(warnings.filter((line) => line.includes('[Text]')).length, 2)
})
