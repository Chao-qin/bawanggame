import { createElement } from 'react'

const SIZES = new Set(['display', 'title', 'heading', 'body', 'meta', 'label', 'mono'])
const TONES = new Set(['default', 'muted', 'accent', 'danger', 'success', 'warning', 'inverse'])
const WEIGHTS = new Set([400, 500, 600, 700, 800])
const ALIGNS = new Set(['start', 'center', 'end'])
const DEV = Boolean(import.meta.env?.DEV) || (typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production')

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
  // The spec writes weight="500"; accept both the string and the number instead of silently losing the class.
  const numericWeight = Number(weight)
  if (WEIGHTS.has(numericWeight)) classes.push(`uiText--w${numericWeight}`)
  if (ALIGNS.has(align)) classes.push(`uiText--align-${align}`)

  // lines wins over truncate when both are given: an explicit line count is the more specific request.
  const clampLines = Number.isInteger(Number(lines)) && Number(lines) > 0 ? Number(lines) : 0
  if (clampLines) classes.push('uiText--lines')
  else if (truncate) classes.push('uiText--truncate')

  if (numeric) classes.push('uiText--numeric')
  if (nowrap) classes.push('uiText--nowrap')
  if (selectable) classes.push('uiText--selectable')
  if (className) classes.push(className)

  const clamped = clampLines
    ? { ...style, WebkitLineClamp: clampLines, lineClamp: clampLines }
    : style

  // Truncation hides the rest of the string from sight; keep the full value available to assistive tech.
  if (DEV && (truncate || clampLines) && !rest.title && !rest['aria-label'] && !rest['aria-labelledby']) {
    console.warn('[Text] truncate/lines hides text: pass title or aria-label with the full value.')
  }

  return createElement(Tag, { ...rest, className: classes.join(' '), style: clamped }, children)
}
