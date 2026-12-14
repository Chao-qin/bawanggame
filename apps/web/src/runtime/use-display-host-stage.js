import { useEffect } from 'react'
import { flashDisplayBox } from './display-host.js'
import { observeResize } from './observe-resize.js'

// Opt-in until both J2ME and MRP have been through the real-device matrix. The default path stays the engine's own
// sizing; turning this on makes DisplayHost own #display/#canvas width and height.
export const DISPLAY_HOST_KEY = 'xiaochao.displayHost.v1'

export function displayHostEnabled(storage = globalThis.localStorage) {
  try {
    return storage?.getItem(DISPLAY_HOST_KEY) === 'on'
  } catch {
    return false
  }
}

/**
 * Applies DisplayHost geometry to the phone stage when the flag is on. `fit` is the existing 画面缩放 choice;
 * `mrp` targets the canvas (MRP moves only the picture) while J2ME targets #display.
 */
export function useDisplayHostStage({ fit = 'contain', mrp = false } = {}) {
  useEffect(() => {
    if (!displayHostEnabled()) return undefined
    const container = document.getElementById('display-container')
    const display = document.getElementById('display')
    const canvas = document.getElementById('canvas')
    const target = mrp ? canvas : display
    if (!container || !target) return undefined
    const changed = []
    const set = (key, value) => {
      if (target.style[key] !== value) {
        changed.push([key, target.style[key]])
        target.style[key] = value
      }
    }
    const apply = () => {
      const rect = container.getBoundingClientRect()
      const width = Number(canvas?.width) || 0
      const height = Number(canvas?.height) || 0
      if (!rect.width || !rect.height || !width || !height) return
      const box = flashDisplayBox(fit, { width: rect.width, height: rect.height }, { width, height })
      if (!box) return
      set('width', `${Math.round(box.width)}px`)
      set('height', `${Math.round(box.height)}px`)
      set('maxWidth', 'none')
      set('maxHeight', 'none')
      if (!mrp) set('flex', 'none')
    }
    apply()
    const frame = requestAnimationFrame(apply)
    const stop = observeResize(container, () => requestAnimationFrame(apply), { win: window })
    const onResize = () => requestAnimationFrame(apply)
    window.addEventListener('resize', onResize)
    window.addEventListener('xiaochao:viewportchange', onResize)
    return () => {
      cancelAnimationFrame(frame)
      stop?.()
      window.removeEventListener('resize', onResize)
      window.removeEventListener('xiaochao:viewportchange', onResize)
      for (const [key, value] of changed.reverse()) target.style[key] = value
    }
  }, [fit, mrp])
}