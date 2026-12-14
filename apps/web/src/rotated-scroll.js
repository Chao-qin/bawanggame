// orientation.js turns #root by 90° when neither the app host nor the browser can lock the screen orientation. While
// it is turned, the layout's vertical axis runs across the screen, and the browser does not reliably give a drag to a
// turned scroller: a sheet over the game could not be scrolled with a finger. A modal scroller therefore takes the
// drag itself, reading the layout points orientation.js stashed on the event (see `layoutY` below). Horizontal lists
// are left alone: the same turned page already makes their drag a vertical one, and the browser handles it.
import { readLayoutTouches } from './orientation.js'

// The download center is a bare dialog too: on a turned page its list needs the same drag handling.
const POPUPS = '.adm-popup, .adm-center-popup, .downloadCenter'
const PANS = /^(auto|scroll)$/

const scrolls = (value, size, client) => PANS.test(value) && size > client + 1

// The turned layout's vertical axis. orientation.js remaps clientX/clientY by defining own properties on each Touch,
// but Android Chrome hands a fresh wrapper to every listener (the window listener that remaps is not the one that
// scrolls), so a document-level drag must not rely on those own properties. orientation.js therefore also stashes the
// mapped points on the TouchEvent itself (__xiaochaoLayoutTouches), which every listener of that dispatch can read.
// screenX (the physical screen axis, never remapped) is the next source: on a 90° clockwise turn the layout's +Y is
// the screen's -X, so the negated screenX is the scroller's axis (a constant width offset does not matter to a drag).
// Some WebViews report screenX as a constant 0, so it is only a fallback; clientY (remapped) is the last one.
const axis = (touch) => typeof touch.screenX === 'number' ? -touch.screenX : touch.clientY

const own = (target, name) => Boolean(target) && Object.prototype.hasOwnProperty.call(target, name)

const layoutY = (event, view) => {
  const stashed = readLayoutTouches(event)?.[0] || event.__xiaochaoLayoutTouches?.[0]
  if (typeof stashed?.clientY === 'number') return stashed.clientY
  const touch = event.touches?.[0]
  if (!touch) return NaN
  // A document-level listener on Android Chrome gets the raw Touch wrapper: its clientX is the physical screen axis,
  // so the turned layout's Y is width - clientX even when orientation.js could not write the stash (fullscreen
  // retargeting, a WebView that drops own properties).
  if (!own(touch, 'clientX') && typeof touch.clientX === 'number' && typeof view?.innerWidth === 'number') return view.innerWidth - touch.clientX
  return axis(touch)
}

/** The turned layout's Y for a pointer. orientation.js usually remaps clientY; if a WebView does not, the raw clientX
 *  still gives it (the physical X axis is the turned Y axis). */
const pointerY = (event, view) => own(event, 'clientY') ? event.clientY
  : typeof event.clientX === 'number' && typeof view?.innerWidth === 'number' ? view.innerWidth - event.clientX
    : event.clientY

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

/** The last open popup's vertical scroller. A fullscreen browser can also make elementFromPoint report the fullscreen
 *  element, so this is the last resort when the touch was retargeted and no point hit the sheet. */
function openPopupScroller(doc, view) {
  const popups = [...(doc.querySelectorAll?.(POPUPS) || [])]
  for (let p = popups.length - 1; p >= 0; p--) {
    const popup = popups[p]
    if (view.getComputedStyle(popup).display === 'none') continue
    // Only the topmost visible popup may scroll. A dialog or picker without a vertical scroller must not let the
    // settings sheet below it move under the finger.
    const nodes = popup.querySelectorAll?.('*') || []
    for (const el of nodes) {
      const style = view.getComputedStyle(el)
      if (scrolls(style.overflowX, el.scrollWidth, el.clientWidth)) continue
      if (scrolls(style.overflowY, el.scrollHeight, el.clientHeight) && el.getBoundingClientRect().height > 0) return el
    }
    return null
  }
  return null
}

/** The scroller at a target/layout point. Usually the touch's own target; a fullscreen browser can retarget the
 *  touch to #root or <body>, so the element under the same layout point stands in for it. */
function scrollerAt(target, point, view, doc) {
  const direct = turnedScroller(target, view)
  if (direct) return direct
  const root = doc.getElementById?.('root')
  if (target !== root && target !== doc.body && target !== doc.documentElement) return null
  if (typeof point?.clientX !== 'number' || typeof point?.clientY !== 'number') return openPopupScroller(doc, view)
  const hit = doc.elementFromPoint?.(point.clientX, point.clientY)
  const under = hit && hit !== target ? turnedScroller(hit, view) : null
  // A popup under the point owns the gesture even when it has no vertical scroller (a picker wheel or a dialog):
  // falling back to the sheet below it would scroll the wrong element.
  if (hit && hit !== target && hit.closest?.(POPUPS)) return under
  return under || openPopupScroller(doc, view)
}

function dragScroller(event, view, doc) {
  const point = readLayoutTouches(event)?.[0] || event.__xiaochaoLayoutTouches?.[0]
  return scrollerAt(event.target, point, view, doc)
}

/** Drags on a turned page's modal scrollers: removes once the page is no longer turned (or the app tells it to). */
export function installTurnedScroll(view = globalThis) {
  const doc = view.document
  if (!doc?.addEventListener) return () => {}
  let drag = null
  let pointer = null
  let pointerTimer = 0
  let touchSeen = false
  const setTimer = view.setTimeout?.bind(view) || setTimeout
  const clearTimer = view.clearTimeout?.bind(view) || clearTimeout
  const turned = () => doc.documentElement?.dataset?.forcedRotation === 'cw'
  const clearPointer = () => {
    if (pointerTimer) clearTimer(pointerTimer)
    pointerTimer = 0
    pointer = null
  }
  const start = (event) => {
    drag = null
    if (!turned() || event.touches?.length !== 1) return
    touchSeen = true
    const scroller = dragScroller(event, view, doc)
    const y = layoutY(event, view)
    if (scroller && Number.isFinite(y)) {
      drag = { scroller, y, top: scroller.scrollTop, moved: false }
      clearPointer()
    } else if (pointer) {
      // Touch events exist but this one did not give us a scroller; the pointer for the same finger can still drive it.
      pointer.orphan = true
    }
  }
  const move = (event) => {
    if (!drag || event.touches?.length !== 1) return
    const y = layoutY(event, view)
    if (!Number.isFinite(y)) return
    const delta = y - drag.y
    if (!drag.moved && Math.abs(delta) < 6) return
    drag.moved = true
    // The finger carries the content: a physical drag that moves the turned list down (layout +Y) lowers scrollTop.
    drag.scroller.scrollTop = drag.top - delta
    // The browser's own gesture is not this scroller's; stop it dragging something else along.
    if (event.cancelable) event.preventDefault()
  }
  const end = () => { drag = null }
  // A WebView that does not deliver touch events (or delivers them without the wrapper the shim can read) still
  // sends pointer events; after a short wait for a touchstart, the pointer carries the same drag. Mapping the layout
  // axis is simpler here: orientation.js writes clientY on the PointerEvent itself.
  const activatePointer = () => {
    if (!pointer || pointer.activated || (touchSeen && !pointer.orphan)) return
    const scroller = scrollerAt(pointer.target, pointer, view, doc)
    if (!scroller) return
    pointer.activated = true
    pointer.scroller = scroller
    pointer.top = scroller.scrollTop
    if (pointerTimer) clearTimer(pointerTimer)
    pointerTimer = 0
  }
  const pointerDown = (event) => {
    if (!turned() || drag || event.pointerType === 'mouse' || event.isPrimary === false) return
    touchSeen = false
    clearPointer()
    pointer = { id: event.pointerId, target: event.target, y: pointerY(event, view), activated: false }
    pointerTimer = setTimer(activatePointer, 80) || 0
  }
  const pointerMove = (event) => {
    if (!pointer || pointer.id !== event.pointerId) return
    const y = pointerY(event, view)
    if (!Number.isFinite(y)) return
    if (!pointer.activated && Math.abs(y - pointer.y) >= 6) activatePointer()
    if (!pointer?.activated) return
    pointer.scroller.scrollTop = pointer.top - (y - pointer.y)
    if (event.cancelable) event.preventDefault()
  }
  const pointerEnd = (event) => {
    if (!pointer || pointer.id !== event.pointerId) return
    clearPointer()
  }

  doc.addEventListener('touchstart', start, { capture: true, passive: true })
  doc.addEventListener('touchmove', move, { capture: true, passive: false })
  doc.addEventListener('touchend', end, { capture: true, passive: true })
  doc.addEventListener('touchcancel', end, { capture: true, passive: true })
  doc.addEventListener('pointerdown', pointerDown, { capture: true, passive: true })
  doc.addEventListener('pointermove', pointerMove, { capture: true, passive: false })
  doc.addEventListener('pointerup', pointerEnd, { capture: true, passive: true })
  doc.addEventListener('pointercancel', pointerEnd, { capture: true, passive: true })
  return () => {
    clearPointer()
    doc.removeEventListener('touchstart', start, { capture: true })
    doc.removeEventListener('touchmove', move, { capture: true })
    doc.removeEventListener('touchend', end, { capture: true })
    doc.removeEventListener('touchcancel', end, { capture: true })
    doc.removeEventListener('pointerdown', pointerDown, { capture: true })
    doc.removeEventListener('pointermove', pointerMove, { capture: true })
    doc.removeEventListener('pointerup', pointerEnd, { capture: true })
    doc.removeEventListener('pointercancel', pointerEnd, { capture: true })
  }
}
