import { Popup } from 'antd-mobile'
import { useEffect, useRef } from 'react'
import { useNativeBack } from '../native-back.js'

const FOCUSABLE = 'button, input, select, textarea, [tabindex="0"]'
const reachable = (node) => !node.disabled && node.offsetParent !== null && !(node.type === 'radio' && !node.checked)

/** Where the focus goes when what had it is gone: the question being asked, what opened the closed layer, or the page on
 *  screen, so that its keys still scroll it. */
export function focusPage(preferred) {
  const opener = preferred?.isConnected && !preferred.closest('[hidden], .adm-popup, .adm-center-popup') ? preferred : null
  const target = document.querySelector('.confirmDialog button') || opener || document.querySelector('.subPage:not([hidden]) .subPageBody, .appShell:not([hidden]) .main')
  target?.focus({ preventScroll: true })
}

/** Keeps Tab inside `box`, whichever of its elements has the focus. */
export function keepTab(event, box) {
  if (event.key !== 'Tab' || !box) return
  const nodes = [...box.querySelectorAll(FOCUSABLE)].filter(reachable)
  const at = document.activeElement
  const edge = event.shiftKey ? nodes[0] : nodes[nodes.length - 1]
  if (box.contains(at) && at !== edge && !(event.shiftKey && at === box)) return
  event.preventDefault()
  const next = event.shiftKey ? nodes[nodes.length - 1] : nodes[0]
  next?.focus()
}

/**
 * A bottom sheet over a page: takes the focus and keeps Tab in it; Escape, the app host's back key and the backdrop close
 * it; the focus goes back to what opened it. Its content is gone while it is closed.
 */
export function Sheet({ open, label, className = '', onClose, children }) {
  const sheet = useRef(null)
  useNativeBack(open, onClose, { escape: true })
  useEffect(() => {
    if (!open) return undefined
    const opener = document.activeElement
    return () => {
      const active = document.activeElement
      // Not when the focus has moved on to another page meanwhile.
      if (!active || active === document.body || active.closest('.adm-popup')) focusPage(opener)
    }
  }, [open])
  return <Popup visible={open} onClose={onClose} closeOnMaskClick destroyOnClose afterShow={() => sheet.current?.focus()}
    className={`sheetPopup ${className}`} maskClassName="optionBackdrop" bodyClassName="optionSheet">
    <section ref={sheet} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} onKeyDown={(event) => keepTab(event, event.currentTarget)}>{children}</section>
  </Popup>
}
