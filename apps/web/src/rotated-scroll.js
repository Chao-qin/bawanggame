// orientation.js turns #root by 90° when neither the app host nor the browser can lock the screen orientation. While
// it is turned, the layout's vertical axis runs across the screen, and the browser does not reliably give a drag to a
// turned scroller: a sheet over the game could not be scrolled with a finger. A modal scroller therefore takes the
// drag itself, reading the physical screen axis (see `axis` below). Horizontal lists are left alone: the same turned
// page already makes their drag a vertical one, and the browser handles it.
const POPUPS = '.adm-popup, .adm-center-popup'
const PANS = /^(auto|scroll)$/

const scrolls = (value, size, client) => PANS.test(value) && size > client + 1

// The turned layout's vertical axis. orientation.js remaps clientX/clientY by defining own properties on each Touch,
// but Android Chrome hands a fresh wrapper to every listener (the window listener that remaps is not the one that
// scrolls), so a document-level drag must not rely on those own properties: its clientY stays the physical one and a
// sideways finger looks like no movement at all. screenX is the physical screen axis and is never remapped; on a 90°
// clockwise turn the layout's +Y is the screen's -X, so the negated screenX is the scroller's axis (a constant width
// offset does not matter to a drag). Synthetic events without screenX keep the remapped clientY.
const axis = (touch) => typeof touch.screenX === 'number' ? -touch.screenX : touch.clientY

/** The vertical scroller a touch inside a popup should move: the nearest one that can scroll, unless a horizontal
 *  list under the finger comes first (then that list keeps the gesture). */
export function turnedScroller(node, view = globalThis) {
  const popup = node?.closest?.(POPUPS)
  if (!popup) return null
  for (let el = node; el && el !== popup.parentElement; el = el.parentElement) {
    const style = view.getComputedStyle(el)
    if (scrolls(style.overflowX, el.scrollWidth, el.clientWidth)) return null
    if (scrolls(style.overflowY, el.scrollHeight, el.clientHeight)) return el
  }
  return null
}

/** Drags on a turned page's modal scrollers: removes once the page is no longer turned (or the app tells it to). */
export function installTurnedScroll(view = globalThis) {
  const doc = view.document
  if (!doc?.addEventListener) return () => {}
  let drag = null
  const turned = () => doc.documentElement?.dataset?.forcedRotation === 'cw'
  const start = (event) => {
    drag = null
    if (!turned() || event.touches?.length !== 1) return
    const scroller = turnedScroller(event.target, view)
    if (scroller) drag = { scroller, y: axis(event.touches[0]), top: scroller.scrollTop, moved: false }
  }
  const move = (event) => {
    if (!drag || event.touches?.length !== 1) return
    const delta = axis(event.touches[0]) - drag.y
    if (!drag.moved && Math.abs(delta) < 6) return
    drag.moved = true
    // The finger carries the content: a physical drag that moves the turned list down (layout +Y) lowers scrollTop.
    drag.scroller.scrollTop = drag.top - delta
    // The browser's own gesture is not this scroller's; stop it dragging something else along.
    if (event.cancelable) event.preventDefault()
  }
  const end = () => { drag = null }
  doc.addEventListener('touchstart', start, { capture: true, passive: true })
  doc.addEventListener('touchmove', move, { capture: true, passive: false })
  doc.addEventListener('touchend', end, { capture: true, passive: true })
  doc.addEventListener('touchcancel', end, { capture: true, passive: true })
  return () => {
    doc.removeEventListener('touchstart', start, { capture: true })
    doc.removeEventListener('touchmove', move, { capture: true })
    doc.removeEventListener('touchend', end, { capture: true })
    doc.removeEventListener('touchcancel', end, { capture: true })
  }
}
