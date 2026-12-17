import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Badge } from './components/Badge.js'
import { Chip } from './components/Chip.js'
import { ListRow } from './components/ListRow.js'
import { StateView } from './components/StateView.js'
import { SurfaceCard } from './components/SurfaceCard.js'

const render = (component) => renderToStaticMarkup(component)

test('the stretched row chevron takes its corners from the card, not a fixed radius', () => {
  const css = readFileSync(fileURLToPath(new URL('./components/ui-components.css', import.meta.url)), 'utf8')
  assert.match(css, /\.uiListRowActions \.bplusRowChevron:only-child \{[^}]*border-radius: 0;/s)
  assert.match(css, /\.uiSurface > \.uiListRow:first-child \.bplusRowChevron:only-child \{\s*border-radius: var\(--ui-radius-lg\) var\(--ui-radius-lg\) 0 0;/)
  assert.match(css, /\.uiSurface > \.uiListRow:last-child \.bplusRowChevron:only-child \{\s*border-radius: 0 0 var\(--ui-radius-lg\) var\(--ui-radius-lg\);/)
})

test('SurfaceCard is an opaque surface by default and supports semantics/padding', () => {
  const one = render(createElement(SurfaceCard, null, '内容'))
  assert.match(one, /^<section class="uiSurface uiSurface--pad-md">/)
  const two = render(createElement(SurfaceCard, { as: 'article', tone: 'raised', padding: 'none', className: 'x' }, '内容'))
  assert.match(two, /^<article class="uiSurface uiSurface--raised uiSurface--pad-none x">/)
})

test('Chip keeps native button behaviour and exposes selection', () => {
  const on = render(createElement(Chip, { selected: true }, '已选'))
  assert.match(on, /^<button type="button" class="uiChip uiChip--selected" aria-pressed="true">/)
  const span = render(createElement(Chip, { as: 'span', selected: false }, '标签'))
  assert.match(span, /^<span class="uiChip" aria-pressed="false">/)
})

test('Badge maps tones and falls back to neutral', () => {
  assert.match(render(createElement(Badge, null, '默认')), /uiBadge--neutral/)
  assert.match(render(createElement(Badge, { tone: 'danger' }, '危险')), /uiBadge--danger/)
  assert.match(render(createElement(Badge, { tone: 'rainbow' }, '?')), /uiBadge--neutral/)
})

test('ListRow composes title, subtitle, meta and actions through Text', () => {
  const markup = render(createElement(ListRow, {
    title: '苏州城', subtitle: '第 3 章', meta: '2 小时前', actions: createElement('button', null, '读取'),
  }))
  assert.match(markup, /class="uiListRow"/)
  assert.match(markup, /uiText--body uiText--tone-default uiText--w700/)
  assert.match(markup, /uiText--meta uiText--tone-muted/)
  assert.match(markup, />读取</)
})

test('StateView carries role and busy state for each state', () => {
  const error = render(createElement(StateView, { state: 'error', title: '加载失败', description: '重试' }))
  assert.match(error, /role="alert"/)
  assert.match(error, /uiState--error/)
  const loading = render(createElement(StateView, { state: 'loading', title: '加载中' }))
  assert.match(loading, /aria-busy="true"/)
  assert.match(loading, /uiStateSpinner/)
  const empty = render(createElement(StateView, { icon: createElement('svg'), title: '空', action: createElement('button', null, '去添加') }))
  assert.match(empty, /uiState--empty/)
  assert.match(empty, /uiStateIcon/)
})