import { createElement } from 'react'
import { Text } from './Text.js'

const TONES = { error: 'danger', offline: 'warning', empty: 'muted', loading: 'muted' }
const ROLES = { error: 'alert', offline: 'status', empty: 'status', loading: 'status' }

/** The fixed empty/error/offline/loading expression used by lists and pages instead of one-off blocks. */
export function StateView({ state = 'empty', title, description, action, icon, className = '', ...rest }) {
  const known = Object.hasOwn(TONES, state) ? state : 'empty'
  return createElement('div', {
    ...rest,
    className: `uiState uiState--${known}${className ? ` ${className}` : ''}`,
    role: ROLES[known],
    'aria-busy': known === 'loading' || undefined,
  },
  icon && createElement('span', { className: 'uiStateIcon', 'aria-hidden': 'true' }, icon),
  known === 'loading' && createElement('span', { className: 'uiStateSpinner', 'aria-hidden': 'true' }),
  title && createElement(Text, { as: 'strong', size: 'heading', tone: TONES[known] }, title),
  description && createElement(Text, { size: 'meta', tone: 'muted' }, description),
  action && createElement('span', { className: 'uiStateAction' }, action),
  )
}