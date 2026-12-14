import { createElement } from 'react'
import { Text } from './Text.js'

/** One line in a list: leading slot, title + subtitle, optional meta and trailing actions. */
export function ListRow({ as: Tag = 'div', title, subtitle, meta, leading, actions, className = '', children, ...rest }) {
  return createElement(Tag, { ...rest, className: `uiListRow${className ? ` ${className}` : ''}` },
    leading && createElement('span', { className: 'uiListRowLeading' }, leading),
    createElement('span', { className: 'uiListRowBody' },
      title && createElement(Text, { as: 'strong', size: 'body', weight: 700 }, title),
      subtitle && createElement(Text, { size: 'meta', tone: 'muted' }, subtitle),
      children,
    ),
    meta && createElement(Text, { as: 'span', size: 'meta', tone: 'muted', className: 'uiListRowMeta' }, meta),
    actions && createElement('span', { className: 'uiListRowActions' }, actions),
  )
}