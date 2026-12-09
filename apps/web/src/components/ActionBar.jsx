import { createContext, useContext } from 'react'
import { createPortal } from 'react-dom'
import './action-bar.css'

export const ActionBarContext = createContext(null)

/** Mount outside the owner's scroll area so commands stay visible without covering the last field. */
export function ActionBar({ children }) {
  const host = useContext(ActionBarContext)
  const bar = <footer className="uiActionBar" aria-label="页面操作"><div>{children}</div></footer>
  return host ? createPortal(bar, host) : null
}
