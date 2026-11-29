import { useEffect, useRef } from 'react'

// The app host's back key (apps/mobile/src/host/protocol.ts) asks window.__XIAOCHAO_NATIVE_BACK_OVERRIDE__ first: what is
// open on top closes before a page is left or the app exits. The newest layer answers.
const layers = []

function sync() {
  if (layers.length) window.__XIAOCHAO_NATIVE_BACK_OVERRIDE__ = () => { layers[layers.length - 1](); return true }
  else delete window.__XIAOCHAO_NATIVE_BACK_OVERRIDE__
}

/** While `open`, the back key calls `onBack` instead of what it would do below. */
export function useNativeBack(open, onBack) {
  const latest = useRef(onBack)
  latest.current = onBack
  useEffect(() => {
    if (!open) return undefined
    const layer = () => latest.current()
    layers.push(layer)
    sync()
    return () => {
      layers.splice(layers.indexOf(layer), 1)
      sync()
    }
  }, [open])
}
