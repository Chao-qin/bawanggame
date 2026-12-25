import { useLayoutEffect, useRef, useState } from 'react'
import { ActionBarContext } from './ActionBar.jsx'
import { useNativeBack } from '../native-back.js'
import { PageBar } from './PageBar.jsx'
import './sub-page.css'

/**
 * A page opened from the lobby: its bar (back, title, `actions`) and an optional row of `tabs` stay put, only what is
 * below them scrolls. `hidden`: another page is open over this one, which keeps its state and scroll position. `scrollKey`:
 * what is shown below the tabs; another one starts at its top. Not for the player, which has its own toolbar.
 */
export function SubPage({ title, actions, tabs, hidden = false, scrollKey, onBack, children }) {
  const body = useRef(null)
  const page = useRef(null)
  const scroll = useRef({ key: scrollKey, top: 0 })
  const focused = useRef(null)
  const [actionsHost, setActionsHost] = useState(null)
  useNativeBack(!hidden, onBack)
  useLayoutEffect(() => {
    if (hidden) return
    if (!page.current || !body.current) return
    if (scroll.current.key !== scrollKey) scroll.current = { key: scrollKey, top: 0 }
    body.current.scrollTop = scroll.current.top
    // The page scrolls in here, not in the body: without the focus, page and arrow keys would scroll nothing. What had it
    // is being hidden with its page, and only loses it later. Back on this page, it returns to where it was.
    if (page.current.contains(document.activeElement)) return
    const last = focused.current
    const target = last?.isConnected && page.current.contains(last) ? last : body.current
    target.focus({ preventScroll: true })
  }, [hidden, scrollKey])
  return <ActionBarContext.Provider value={actionsHost}><section ref={page} className="subPage" hidden={hidden} aria-label={title} onFocus={(event) => { if (page.current?.contains(event.target)) focused.current = event.target }}>
    <PageBar title={title} onBack={onBack} actions={actions} />
    {tabs && <div className="subPageTabs">{tabs}</div>}
    <main ref={body} className="subPageBody" tabIndex={-1}
      // A hidden page reports the position it lost.
      onScroll={(event) => { if (event.target === body.current && body.current.clientHeight) scroll.current.top = body.current.scrollTop }}>
      <div className="subPageColumn">{children}</div>
    </main>
    <div className="uiActionBarHost" ref={setActionsHost} />
  </section></ActionBarContext.Provider>
}
