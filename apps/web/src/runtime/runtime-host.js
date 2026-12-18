// RuntimeHost composition: one object combines the kernel lifecycle, the display contract, the input router and the
// save adapter. Existing players can adopt it incrementally; tests can drive it without an emulator.
import { createKernelLifecycle } from './kernel-registry.js'

export function createRuntimeHost({ manifest, display = null, input = null, saves = null, load, destroy, report, flush } = {}) {
  const kernel = createKernelLifecycle(manifest, {
    load,
    destroy,
    report,
    flush: async () => {
      await saves?.flush?.()
      input?.flush?.()
      await flush?.()
    },
  })
  let displayBox = display
  const host = {
    manifest: kernel.manifest,
    state: () => kernel.state(),
    error: () => kernel.error(),
    display: () => displayBox,
    setDisplay: (box) => { displayBox = box; return host },
    boot: async () => { await kernel.boot(); return host },
    run: () => { kernel.run(); return host },
    pause: () => { kernel.pause(); return host },
    flush: async () => { await kernel.flush(); return host },
    destroy: async () => { input?.flush?.(); await kernel.destroy(); return host },
    input,
    saves,
  }
  return host
}