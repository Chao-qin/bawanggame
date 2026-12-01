// ResizeObserver may be unavailable (older WebViews, test envs). Fall back to re-checking after layout
// on window/viewport/fullscreen events so toolbar-only changes still re-measure and (for J2ME) refit.

const FALLBACK_EVENTS = ['resize', 'xiaochao:viewportchange', 'fullscreenchange', 'webkitfullscreenchange']

/**
 * Observe one or more elements for size changes; `callback` receives no guaranteed arguments.
 * Returns a disconnect function. Without ResizeObserver, listens on `win` for layout-changing events
 * and schedules `callback` after layout (requestAnimationFrame, else setTimeout 0).
 */
export function observeResize(targets, callback, { win = globalThis, events = FALLBACK_EVENTS } = {}) {
  const list = (Array.isArray(targets) ? targets : [targets]).filter(Boolean)
  const Ctor = win?.ResizeObserver || globalThis.ResizeObserver
  if (typeof Ctor === 'function') {
    const observer = new Ctor(callback)
    for (const node of list) observer.observe(node)
    return () => observer.disconnect()
  }
  const schedule = () => {
    const run = () => callback()
    if (typeof win?.requestAnimationFrame === 'function') win.requestAnimationFrame(run)
    else if (typeof win?.setTimeout === 'function') win.setTimeout(run, 0)
    else run()
  }
  const target = win?.addEventListener ? win : null
  if (!target) return () => {}
  for (const type of events) target.addEventListener(type, schedule, { passive: true })
  return () => {
    for (const type of events) target.removeEventListener(type, schedule)
  }
}
