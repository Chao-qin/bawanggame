import { createElement } from 'react'

const TONES = new Set(['neutral', 'accent', 'danger', 'success', 'warning', 'info'])

/** A short status word; the colour is never the only signal. */
export function Badge({ as: Tag = 'span', tone = 'neutral', className = '', children, ...rest }) {
  return createElement(Tag, {
    ...rest,
    className: `uiBadge uiBadge--${TONES.has(tone) ? tone : 'neutral'}${className ? ` ${className}` : ''}`,
  }, children)
}