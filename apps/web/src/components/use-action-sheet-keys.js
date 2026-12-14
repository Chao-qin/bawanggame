import { useEffect, useRef } from 'react'

// antd-mobile 5.43 renders every ActionSheet action as `<a class="adm-plain-anchor adm-action-sheet-button-item">` with
// no href or tabindex, so an action is not in the tab order and Enter does nothing. This hook turns the actions of an
// open sheet into focusable menu items, names the dialog and gives it the same keys the app's old custom menus had:
// arrows/Home/End move (wrapping), Enter/Space activate, Tab closes.
const ACTION = '.adm-action-sheet-button-item'
const KEYPAD_ACTIONS = [
  { role: 'menuitem' },
  { role: 'menuitem' },
  { role: 'menuitem' },
  { role: 'menuitem' },
  { role: 'menuitem' },
]

/**
 * `open`: whether the sheet is open. `popupClass`: the class ActionSheet was given as `popupClassName` (it lands on the
 * 0x0 `.adm-popup` wrapper; the visible sheet is `.adm-action-sheet` inside it). `label`: the dialog's accessible name.
 * `actions`: one entry per ActionSheet action, in render order (`{ role, checked }`). The cancel action is appended by
 * antd after these and gets role `menuitem`. `initialIndex`: the action focused on open. `onClose`: called by Tab.
 */
export function useActionSheetKeys({ open, popupClass, label, actions = KEYPAD_ACTIONS, initialIndex = 0, onClose }) {
  const latest = useRef({ actions, initialIndex, onClose })
  latest.current = { actions, initialIndex, onClose }

  useEffect(() => {
    if (!open) return undefined
    let request = 0
    let sheet = null
    let attempts = 0

    const items = () => (sheet ? [...sheet.querySelectorAll(ACTION)] : [])

    const onKeyDown = (event) => {
      if (event.defaultPrevented || event.isComposing) return
      const list = items()
      const at = list.indexOf(document.activeElement)
      if (event.key === 'Tab') {
        // The old menus closed on Tab instead of keeping the page behind them in the tab order.
        event.preventDefault()
        latest.current.onClose?.()
        return
      }
      if (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar') {
        if (at < 0) return
        event.preventDefault()
        list[at].click()
        return
      }
      const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: -1 }[event.key]
      if (next === undefined || !list.length) return
      event.preventDefault()
      list[((next % list.length) + list.length) % list.length].focus({ preventScroll: true })
    }

    const setup = () => {
      const popup = document.querySelector(`.adm-popup.${popupClass}`)
      const found = popup?.querySelector('.adm-action-sheet')
      // The popup mounts after a commit and animates in: retry until the visible sheet exists.
      if (!found || !found.getClientRects().length) {
        if (attempts++ < 120) request = requestAnimationFrame(setup)
        return
      }
      sheet = found
      sheet.setAttribute('role', 'dialog')
      sheet.setAttribute('aria-label', label)
      const list = items()
      const cancel = sheet.querySelector('.adm-action-sheet-cancel')
      list.forEach((item) => {
        item.tabIndex = 0
        if (cancel?.contains(item)) {
          item.setAttribute('role', 'menuitem')
          return
        }
        const index = [...sheet.querySelectorAll('.adm-action-sheet-button-list .adm-action-sheet-button-item')].indexOf(item)
        const action = latest.current.actions[index] || KEYPAD_ACTIONS[0]
        item.setAttribute('role', action.role || 'menuitem')
        if (action.role === 'menuitemradio' || action.role === 'menuitemcheckbox') item.setAttribute('aria-checked', String(Boolean(action.checked)))
      })
      sheet.addEventListener('keydown', onKeyDown)
      // The selected theme (or first command) takes the focus, unless something already has it in the sheet.
      if (!sheet.contains(document.activeElement)) {
        const target = list[latest.current.initialIndex] || list[0]
        target?.focus({ preventScroll: true })
      }
    }

    request = requestAnimationFrame(setup)
    return () => {
      cancelAnimationFrame(request)
      if (sheet) sheet.removeEventListener('keydown', onKeyDown)
    }
  }, [open, popupClass, label])
}
