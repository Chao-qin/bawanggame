import { Popup } from 'antd-mobile'
import { useEffect, useRef } from 'react'
import { useNativeBack } from '../native-back.js'

const FOCUSABLE = 'button, input, select, textarea, [tabindex="0"]'
const reachable = (node) => !node.disabled && node.offsetParent !== null && !(node.type === 'radio' && !node.checked)

/** Where the focus goes when what had it is gone: the page on screen, so that its keys still scroll it. */
export function focusPage(preferred) {
  const opener = preferred?.isConnected && !preferred.closest('[hidden]') ? preferred : null
  const target = opener || document.querySelector('.subPage:not([hidden]) .subPageBody, .appShell:not([hidden]) .main')
  target?.focus({ preventScroll: true })
}

/**
 * A bottom sheet over a page: takes the focus and keeps Tab in it; Escape, the app host's back key and the backdrop close
 * it; the focus goes back to what opened it. Its content is gone while it is closed.
 */
export function Sheet({ open, label, className = '', onClose, children }) {
  const sheet = useRef(null)
  const latest = useRef(onClose)
  latest.current = onClose
  useNativeBack(open, onClose)
  useEffect(() => {
    if (!open) return undefined
    const opener = document.activeElement
    const close = (event) => event.key === 'Escape' && latest.current()
    window.addEventListener('keydown', close)
    return () => {
      window.removeEventListener('keydown', close)
      const active = document.activeElement
      // Not when the focus has moved on to another page meanwhile.
      if (!active || active === document.body || active.closest('.adm-popup')) focusPage(opener)
    }
  }, [open])
  return <Popup visible={open} onClose={onClose} closeOnMaskClick destroyOnClose afterShow={() => sheet.current?.focus()}
    className={`sheetPopup ${className}`} maskClassName="optionBackdrop" bodyClassName="optionSheet">
    <section ref={sheet} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} onKeyDown={(event) => {
      if (event.key !== 'Tab') return
      const nodes = [...event.currentTarget.querySelectorAll(FOCUSABLE)].filter(reachable)
      const edge = event.shiftKey ? nodes[0] : nodes[nodes.length - 1]
      if (event.target !== edge && !(event.shiftKey && event.target === event.currentTarget)) return
      event.preventDefault()
      const next = event.shiftKey ? nodes[nodes.length - 1] : nodes[0]
      next?.focus()
    }}>{children}</section>
  </Popup>
}
