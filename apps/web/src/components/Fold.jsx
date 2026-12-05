import { useState } from 'react'
import { Collapse } from 'antd-mobile'
import './fold.css'

/**
 * A section that folds away, over the library's Collapse so it behaves like the other controls: a header that says whether
 * it is open, and the content below it. Controlled with `open`/`onToggle`, or uncontrolled with `defaultOpen`.
 */
export function Fold({ open, defaultOpen = false, onToggle, title, meta, className = '', children }) {
  const controlled = open !== undefined
  const [innerOpen, setInnerOpen] = useState(defaultOpen)
  const shown = controlled ? open : innerOpen
  const toggle = () => {
    if (!controlled) setInnerOpen(!shown)
    onToggle?.(!shown)
  }
  return <Collapse className={`uiFold ${className}`} activeKey={shown ? ['fold'] : []} onChange={toggle}>
    <Collapse.Panel key="fold"
      title={<button type="button" className="uiFoldToggle" aria-expanded={shown}
        onClick={(event) => { event.stopPropagation(); toggle() }}>
        <span className="uiFoldTitle" role="heading" aria-level="3">{title}</span>{meta && <small>{meta}</small>}
      </button>}
      arrowIcon={(active) => <span className="uiFoldAction">{active ? '收起' : '展开'}</span>}>
      <div className="uiFoldBody">{children}</div>
    </Collapse.Panel>
  </Collapse>
}
