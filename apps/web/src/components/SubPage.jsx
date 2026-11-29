import { Button } from 'antd-mobile'
import { LeftOutline } from 'antd-mobile-icons'
import { useLayoutEffect, useRef } from 'react'
import { useNativeBack } from '../native-back.js'
import './sub-page.css'

/**
 * A page opened from the lobby: its bar (back, title, `actions`) and an optional row of `tabs` stay put, only what is
 * below them scrolls. `hidden`: another page is open over this one, which keeps its state and scroll position. `scrollKey`:
 * what is shown below the tabs; another one starts at its top. Not for the player, which has its own toolbar.
 */
export function SubPage({ title, actions, tabs, hidden = false, scrollKey, onBack, children }) {
  const body = useRef(null)
  const scroll = useRef({ key: scrollKey, top: 0 })
  useNativeBack(!hidden, onBack)
  useLayoutEffect(() => {
    if (hidden) return
    if (scroll.current.key !== scrollKey) scroll.current = { key: scrollKey, top: 0 }
    body.current.scrollTop = scroll.current.top
    // The page scrolls in here, not in the body: without the focus, page and arrow keys would scroll nothing.
    if (!document.activeElement || document.activeElement === document.body) body.current.focus({ preventScroll: true })
  }, [hidden, scrollKey])
  return <section className="subPage" hidden={hidden} aria-label={title}>
    <header className="subPageBar">
      <Button className="subPageBack" fill="none" onClick={onBack} aria-label="返回"><LeftOutline aria-hidden="true" /></Button>
      <h1 className="subPageTitle">{title}</h1>
      <div className="subPageActions">{actions}</div>
    </header>
    {tabs && <div className="subPageTabs">{tabs}</div>}
    <main ref={body} className="subPageBody" tabIndex={-1}
      // A hidden page reports the position it lost.
      onScroll={(event) => { if (event.target === body.current && body.current.clientHeight) scroll.current.top = body.current.scrollTop }}>
      <div className="subPageColumn">{children}</div>
    </main>
  </section>
}
