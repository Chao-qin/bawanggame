import { createElement } from 'react'

const SIZES = new Set(['display', 'title', 'heading', 'body', 'meta', 'label', 'mono'])
const TONES = new Set(['default', 'muted', 'accent', 'danger', 'success', 'warning', 'inverse'])
const WEIGHTS = new Set([400, 500, 600, 700, 800])
const ALIGNS = new Set(['start', 'center', 'end'])

/**
 * The one text primitive. It renders a span by default and keeps every typographic choice in
 * --ui-font-* tokens, so a page never owns a font size, weight, line height, colour or clamp.
 *
 * `as` exists for semantics (h1–h3, p, a, code) while the visual role stays a `size` variant.
 * Game canvases and third-party runtime DOM are outside this component.
 */
export function Text({
  as: Tag = 'span',
  size = 'body',
  tone = 'default',
  weight,
  align,
  truncate = false,
  lines,
  numeric = false,
  nowrap = false,
  selectable = false,
  className = '',
  style,
  children,
  ...rest
}) {
  const classes = ['uiText', `uiText--${SIZES.has(size) ? size : 'body'}`, `uiText--tone-${TONES.has(tone) ? tone : 'default'}`]
  if (WEIGHTS.has(weight)) classes.push(`uiText--w${weight}`)
  if (ALIGNS.has(align)) classes.push(`uiText--align-${align}`)
  if (truncate && !lines) classes.push('uiText--truncate')
  if (lines) classes.push('uiText--lines')
  if (numeric) classes.push('uiText--numeric')
  if (nowrap) classes.push('uiText--nowrap')
  if (selectable) classes.push('uiText--selectable')
  if (className) classes.push(className)

  const clamp = Number.isInteger(lines) && lines > 0
    ? { ...style, WebkitLineClamp: lines, lineClamp: lines }
    : style

  return createElement(Tag, { ...rest, className: classes.join(' '), style: clamp }, children)
}
