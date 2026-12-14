import { useEffect, useRef } from 'react'
import { reportError } from '../error-reporting.js'
import { computeDisplayBox } from './display-host.js'
import { createInputRouter } from './input-host.js'
import { KERNEL_MANIFESTS } from './kernel-manifests.js'
import { observeResize } from './observe-resize.js'
import { createRuntimeHost } from './runtime-host.js'

/**
 * Binds one player to the V2 RuntimeHost: the kernel manifest is registered, the display box follows the stage size,
 * and the input router is flushed when the player leaves. The engine keeps its existing boot path, so this is an
 * additive host around it rather than a second loader.
 */
export function useRuntimeHost({ runtime, game, containerRef, contentRef, saves, input: inputBridge, mode = 'aspect', autoDisplay = true }) {
  const hostRef = useRef(null)
  useEffect(() => {
    const manifest = KERNEL_MANIFESTS[runtime]
    if (!manifest) return undefined
    const input = inputBridge || createInputRouter()
    const host = createRuntimeHost({
      manifest,
      input,
      saves,
      load: async () => {},
      report: (event) => reportError(new Error(event.message), { kind: 'runtime', context: `${runtime}:kernel` }),
    })
    hostRef.current = host
    host.boot()
    const update = () => {
      if (!autoDisplay) return
      const element = containerRef.current
      if (!element) return
      const rect = element.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      const canvas = element.querySelector?.('#canvas')
      const content = contentRef?.current || (canvas?.width > 0 && canvas?.height > 0 ? { width: canvas.width, height: canvas.height } : null)
      host.setDisplay(computeDisplayBox({
        container: { width: rect.width, height: rect.height },
        content: content?.width > 0 && content?.height > 0 ? content : { width: rect.width, height: rect.height },
        mode,
      }))
    }
    update()
    const stop = autoDisplay && containerRef.current ? observeResize(containerRef.current, update, { win: window }) : null
    window.__XIAOCHAO_RUNTIME_HOST__ = host
    return () => {
      stop?.()
      host.destroy()
      if (hostRef.current === host) hostRef.current = null
      if (window.__XIAOCHAO_RUNTIME_HOST__ === host) delete window.__XIAOCHAO_RUNTIME_HOST__
    }
  }, [runtime, game?.file, mode, inputBridge])
  return hostRef
}