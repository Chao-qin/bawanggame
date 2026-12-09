import { useId, useState } from 'react'
import { DownOutline } from 'antd-mobile-icons'
import './fold.css'

/**
 * A section that folds away, over the library's Collapse so it behaves like the other controls: a header that says whether
 * it is open, and the content below it. Controlled with `open`/`onToggle`, or uncontrolled with `defaultOpen`.
 */
export function Fold({ open, defaultOpen = false, onToggle, title, meta, className = '', children }) {
  const controlled = open !== undefined
  const bodyId = useId()
  const [innerOpen, setInnerOpen] = useState(defaultOpen)
  const shown = controlled ? open : innerOpen
  const toggle = () => {
    if (!controlled) setInnerOpen(!shown)
    onToggle?.(!shown)
  }
  return <section className={`uiFold ${className}`}>
    <button type="button" className="uiFoldToggle" aria-expanded={shown} aria-controls={bodyId} onClick={toggle}>
      <span className="uiFoldHeading"><span className="uiFoldTitle">{title}</span>{meta && <small>{meta}</small>}</span>
      <span className="uiFoldAction"><span>{shown ? '收起' : '展开'}</span><DownOutline aria-hidden="true" /></span>
    </button>
    <div id={bodyId} className="uiFoldBody" hidden={!shown}>{shown && children}</div>
  </section>
}
