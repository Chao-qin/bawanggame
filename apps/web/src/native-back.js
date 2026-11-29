import { useEffect, useRef } from 'react'

// The app host's back key (apps/mobile/src/host/protocol.ts) asks window.__XIAOCHAO_NATIVE_BACK_OVERRIDE__ first: what is
// open on top closes before a page is left or the app exits. The newest layer answers.
const layers = []

// Escape closes the top layer too, when that is something over a page (not a page): one key press, one layer.
function onEscape(event) {
  const top = layers[layers.length - 1]
  if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || !top?.escape) return
  event.preventDefault()
  top.close()
}

function sync() {
  if (layers.length) window.__XIAOCHAO_NATIVE_BACK_OVERRIDE__ = () => { layers[layers.length - 1].close(); return true }
  else delete window.__XIAOCHAO_NATIVE_BACK_OVERRIDE__
  window.removeEventListener('keydown', onEscape)
  if (layers.length) window.addEventListener('keydown', onEscape)
}

/** While `open`, the back key calls `onBack` instead of what it would do below; with `escape`, so does Escape. */
export function useNativeBack(open, onBack, { escape = false } = {}) {
  const latest = useRef(onBack)
  latest.current = onBack
  useEffect(() => {
    if (!open) return undefined
    const layer = { escape, close: () => latest.current() }
    layers.push(layer)
    sync()
    return () => {
      layers.splice(layers.indexOf(layer), 1)
      sync()
    }
  }, [open])
}
