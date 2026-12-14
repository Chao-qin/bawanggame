import { useEffect } from 'react'

let openLayers = 0

/**
 * Marks the document while any sheet/modal is open, so the chrome can drop the bottom-bar blur (design system §1.4:
 * 弹层打开时底栏 blur 关闭). Layers can nest, so it is a counter, not a boolean.
 */
export function usePopupOpen(open) {
  useEffect(() => {
    if (!open) return undefined
    openLayers += 1
    document.body.dataset.popupOpen = 'true'
    return () => {
      openLayers = Math.max(0, openLayers - 1)
      if (!openLayers) delete document.body.dataset.popupOpen
    }
  }, [open])
}
