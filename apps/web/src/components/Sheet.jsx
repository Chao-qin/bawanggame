import { Popup } from 'antd-mobile'
import { useEffect, useRef } from 'react'
import { useNativeBack } from '../native-back.js'
import { usePopupOpen } from '../popup-open.js'

const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex]'
const reachable = (node) => node.tabIndex >= 0 && !node.matches(':disabled, [aria-disabled="true"]')
  && Boolean(node.getClientRects().length) && !node.closest('[inert], [hidden], [aria-hidden="true"]')
  && getComputedStyle(node).visibility === 'visible'

/** Whether something is being asked (use-confirm.js): the question has the focus and Tab, and gives them back itself. */
export const question = { open: false }

/** Where the focus goes when what had it is gone: what opened the closed layer, or the page on screen, so that its keys
 *  still scroll it. */
export function focusPage(preferred) {
  if (question.open) return
  // In a game the opener can be in a sheet that is still open, and the sheet is what is below.
  const sheet = [...document.querySelectorAll('.runtimeSheetPanel')].find((panel) => panel.dataset.open === 'true')
  const usable = preferred?.isConnected && preferred !== document.body && !preferred.closest('[hidden], .adm-center-popup')
  const opener = usable && (!preferred.closest('.adm-popup') || sheet?.contains(preferred)) ? preferred : null
  const target = opener || sheet || document.querySelector('.subPage:not([hidden]) .subPageBody, .appShell:not([hidden]) .main')
  target?.focus({ preventScroll: true })
}

/** Keeps Tab inside `box`, whichever of its elements has the focus. */
export function keepTab(event, box) {
  if (event.key !== 'Tab' || event.defaultPrevented || !box) return
  const nodes = [...box.querySelectorAll(FOCUSABLE)].filter(reachable)
  const at = document.activeElement
  // A nested picker or selection popup handles its own keyboard navigation.
  const activePopup = at?.closest('.adm-popup, .adm-center-popup')
  if (activePopup && !box.contains(at) && activePopup !== box.closest('.adm-popup, .adm-center-popup')) return
  if (!nodes.length) { event.preventDefault(); box.focus({ preventScroll: true }); return }
  const edge = event.shiftKey ? nodes[0] : nodes[nodes.length - 1]
  if (box.contains(at) && at !== edge && !(event.shiftKey && at === box)) return
  event.preventDefault()
  const next = event.shiftKey ? nodes[nodes.length - 1] : nodes[0]
  next?.focus()
}

/**
 * A bottom sheet over a page: takes the focus and keeps Tab in it; Escape, the app host's back key and the backdrop close
 * it; the focus goes back to what opened it. Its content is gone while it is closed. `getContainer`: where it is put.
 */
export function Sheet({ open, label, className = '', onClose, getContainer, children }) {
  const sheet = useRef(null)
  useNativeBack(open, onClose, { escape: true })
  usePopupOpen(open)
  useEffect(() => {
    if (!open) return undefined
    const opener = document.activeElement
    // On the window: what had the focus in the sheet can be disabled or gone.
    const tab = (event) => { if (!question.open) keepTab(event, sheet.current) }
    window.addEventListener('keydown', tab)
    return () => {
      window.removeEventListener('keydown', tab)
      const active = document.activeElement
      // Not when the focus has moved on to another page meanwhile.
      if (!active || active === document.body || active.closest('.adm-popup')) focusPage(opener)
    }
  }, [open])
  return <Popup visible={open} onClose={onClose} closeOnMaskClick destroyOnClose getContainer={getContainer} afterShow={() => sheet.current?.focus()}
    className={`sheetPopup ${className}`} maskClassName="optionBackdrop" bodyClassName="optionSheet">
    <section ref={sheet} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}>{children}</section>
  </Popup>
}
