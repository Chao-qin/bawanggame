import { createElement } from 'react'

/** A compact, selectable label. Buttons keep their native keyboard and focus behaviour. */
export function Chip({ as: Tag = 'button', selected = false, disabled = false, className = '', children, ...rest }) {
  return createElement(Tag, {
    ...rest,
    ...(Tag === 'button' ? { type: rest.type || 'button', disabled } : { 'aria-disabled': disabled || undefined }),
    className: `uiChip${selected ? ' uiChip--selected' : ''}${className ? ` ${className}` : ''}`,
    'aria-pressed': selected,
  }, children)
}