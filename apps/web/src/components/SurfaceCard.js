import { createElement } from 'react'

const PADDINGS = new Set(['none', 'sm', 'md', 'lg'])

/** The opaque content container: media, rows and actions sit on it; glass is only for the outer chrome. */
export function SurfaceCard({ as: Tag = 'section', tone = 'surface', padding = 'md', className = '', children, ...rest }) {
  const toneClass = tone === 'raised' ? ' uiSurface--raised' : ''
  const padClass = PADDINGS.has(padding) ? ` uiSurface--pad-${padding}` : ' uiSurface--pad-md'
  return createElement(Tag, { ...rest, className: `uiSurface${toneClass}${padClass}${className ? ` ${className}` : ''}` }, children)
}