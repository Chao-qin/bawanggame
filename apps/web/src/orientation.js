// Turns the whole app when a game asks for portrait or landscape (the 「布局方向」 choice, or a J2ME game's own
// screen orientation), and hands rotation back to the device for 'auto'. In order of preference:
//   1. the installed app's host rotates its activity (apps/mobile/src/host/orientation.ts);
//   2. the browser locks the screen orientation (screen.orientation.lock: Android Chrome in fullscreen);
//   3. on a touch device, the page rotates #root by 90° (CSS) while the device is held the other way.
// While the page is rotated, every reader of pointer coordinates (Konva keypads, the touchpad, the J2ME and MRP
// engines) works in the rotated layout's coordinates: getBoundingClientRect, elementFromPoint and the client
// coordinates of pointer, mouse and touch events are translated for elements inside #root. Ruffle reads offsetX,
// which the browser already reports in the element's own (rotated) coordinates.
// Caveat: Android Chrome recreates Touch wrappers per listener, so own properties written here can be gone for a
// later document-level listener. Pointer events keep them; a touch reader that needs the turned axis takes it from
// screenX (see rotated-scroll.js) instead of trusting a remapped clientY.
export const ORIENTATION_MODES = Object.freeze(['auto', 'portrait', 'landscape'])
const POINTER_EVENTS = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'pointerover', 'pointerout', 'pointerenter', 'pointerleave',
  'mousedown', 'mousemove', 'mouseup', 'mouseover', 'mouseout', 'click', 'dblclick', 'contextmenu', 'wheel',
  'touchstart', 'touchmove', 'touchend', 'touchcancel']

// The mapped points for one event dispatch. The shim writes here and on the event itself; readers use the exported
// WeakMap accessor first, because it works even when the event object is not extensible (some WebViews refuse the own
// property) and does not depend on the Touch wrappers, which Android Chrome recreates for each listener.
const layoutTouchesByEvent = new WeakMap()

/** The turned-layout touches orientation.js mapped for this event, or undefined outside a turned page. */
export function readLayoutTouches(event) {
  return layoutTouchesByEvent.get(event)
}

/** Maps a physical viewport point to the rotated layout (rotated 90° clockwise, physical width `width`). */
export function toLayoutPoint(x, y, width) {
  return [y, width - x]
}

/** Maps a rotated-layout point back to the physical viewport. */
export function toPhysicalPoint(x, y, width) {
  return [width - y, x]
}

/** The rotated-layout box of an element from its physical (axis-aligned) box. */
export function toLayoutRect(rect, width) {
  return { left: rect.top, top: width - rect.right, width: rect.height, height: rect.width }
}

function nativeHost(win) {
  const host = win.__XIAOCHAO_RN_HOST__
  return host && typeof host.send === 'function' && Array.isArray(host.capabilities) && host.capabilities.includes('orientation.lock') ? host : null
}

function fullscreenElement(doc) {
  return doc.fullscreenElement || doc.webkitFullscreenElement || null
}

function coarsePointer(win) {
  try { return Boolean(win.matchMedia?.('(pointer: coarse)')?.matches) } catch { return false }
}

function installCoordinateShim(win, root) {
  const doc = win.document
  const elementProto = win.Element.prototype
  const docProto = win.Document.prototype
  const rect = elementProto.getBoundingClientRect
  const fromPoint = docProto.elementFromPoint
  const fromPoints = docProto.elementsFromPoint
  const width = () => win.innerWidth
  const inside = (node) => node && node !== root && root.contains(node)
  // Some browsers retarget fullscreen touches to the fullscreen element itself (#root); the coordinates still belong
  // to the turned page, so the shim must map those events too (the popup's own listeners may never see the touch).
  const containsTarget = (node) => node === root || node === doc.body || node === doc.documentElement || inside(node)
  const mapped = new WeakSet()

  elementProto.getBoundingClientRect = function getBoundingClientRect() {
    const box = rect.call(this)
    if (!inside(this)) return box
    const layout = toLayoutRect(box, width())
    return new win.DOMRect(layout.left, layout.top, layout.width, layout.height)
  }
  docProto.elementFromPoint = function elementFromPoint(x, y) {
    return fromPoint.call(this, ...toPhysicalPoint(x, y, width()))
  }
  if (fromPoints) {
    docProto.elementsFromPoint = function elementsFromPoint(x, y) {
      return fromPoints.call(this, ...toPhysicalPoint(x, y, width()))
    }
  }

  const remap = (target) => {
    if (!target || mapped.has(target) || typeof target.clientX !== 'number') return
    mapped.add(target)
    const [x, y] = toLayoutPoint(target.clientX, target.clientY, width())
    for (const [name, value] of [['clientX', x], ['clientY', y], ['pageX', x], ['pageY', y], ['x', x], ['y', y]]) {
      try { Object.defineProperty(target, name, { value, configurable: true }) } catch {}
    }
  }
  // Android Chrome returns a fresh Touch wrapper to each listener, so an own property written here can be gone by the
  // time a document-level reader asks for it. The event object itself is stable for the whole dispatch, so the mapped
  // points are kept there too: any listener can read the same layout coordinates without depending on wrapper identity.
  const layoutPoints = (list) => {
    const points = []
    if (!list) return points
    for (let i = 0; i < list.length; i++) {
      const touch = list[i]
      if (typeof touch?.clientX !== 'number' || typeof touch?.clientY !== 'number') continue
      const [x, y] = toLayoutPoint(touch.clientX, touch.clientY, width())
      points.push({ clientX: x, clientY: y })
    }
    return points
  }
  const stash = (event, name, points) => {
    if (!points.length) return
    if (name === '__xiaochaoLayoutTouches') layoutTouchesByEvent.set(event, points)
    try { Object.defineProperty(event, name, { value: points, configurable: true }) } catch {}
  }
  const onEvent = (event) => {
    if (!containsTarget(event.target)) return
    remap(event)
    // Read the physical lists once: a second access may already be a new wrapper, and the points must be computed
    // before any own-property remap mutates them.
    const lists = [
      ['__xiaochaoLayoutTouches', event.touches],
      ['__xiaochaoLayoutChangedTouches', event.changedTouches],
      ['__xiaochaoLayoutTargetTouches', event.targetTouches],
    ]
    for (const [name, list] of lists) stash(event, name, layoutPoints(list))
    // The wrapper mutation still serves readers that happen to get the same wrapper; the event stash is the one that
    // survives Android Chrome's wrapper recreation.
    for (const [, list] of lists) {
      if (list) for (let i = 0; i < list.length; i++) remap(list[i])
    }
  }
  POINTER_EVENTS.forEach((type) => win.addEventListener(type, onEvent, { capture: true, passive: true }))

  return () => {
    elementProto.getBoundingClientRect = rect
    docProto.elementFromPoint = fromPoint
    if (fromPoints) docProto.elementsFromPoint = fromPoints
    POINTER_EVENTS.forEach((type) => win.removeEventListener(type, onEvent, { capture: true }))
  }
}

/** One controller per window; the app installs it at start (main.jsx) and publishes request() for the runtimes. */
export function createOrientationController(win = window) {
  const doc = win.document
  let requested = 'auto'
  let sent = null
  let locked = null
  let removeShim = null

  const rotated = () => doc.documentElement.dataset.forcedRotation === 'cw'

  function setRotation(on) {
    if (on === rotated()) return
    const root = doc.getElementById('root')
    if (on && !root) return
    if (on) {
      doc.documentElement.dataset.forcedRotation = 'cw'
      removeShim = installCoordinateShim(win, root)
    } else {
      delete doc.documentElement.dataset.forcedRotation
      removeShim?.()
      removeShim = null
    }
    // responsive.js re-reads the (now swapped) viewport and every layout follows.
    win.dispatchEvent(new win.Event('resize'))
  }

  // A fullscreen player is in the top layer, so CSS turns that element as well as #root when a native lock is
  // unavailable. Once the device rotates, the resize event removes the fallback transform.
  function update() {
    const physical = win.innerWidth >= win.innerHeight ? 'landscape' : 'portrait'
    setRotation(requested !== 'auto' && !nativeHost(win) && coarsePointer(win) && physical !== requested)
  }

  // Leaving fullscreen releases the browser's screen lock; the next fullscreen entry has to lock again.
  function onFullscreenChange() {
    if (!fullscreenElement(doc)) locked = null
    update()
  }

  function request(mode) {
    const next = ORIENTATION_MODES.includes(mode) ? mode : 'auto'
    requested = next
    const host = nativeHost(win)
    if (host) {
      // 'auto' always goes out: another document (a runtime frame) may have locked the host since this one last sent.
      if (sent !== next || next === 'auto') host.send('orientation.lock', { mode: next })
      sent = next
      setRotation(false)
      return
    }
    const orientation = win.screen?.orientation
    if (next === 'auto') {
      if (locked) try { orientation?.unlock?.() } catch {}
      locked = null
    } else if (locked !== next && typeof orientation?.lock === 'function') {
      locked = next
      orientation.lock(next).then(update, () => { if (locked === next) locked = null })
    }
    update()
  }

  win.addEventListener('resize', update)
  win.addEventListener('orientationchange', update)
  doc.addEventListener?.('fullscreenchange', onFullscreenChange)
  doc.addEventListener?.('webkitfullscreenchange', onFullscreenChange)
  return {
    request,
    get requested() { return requested },
    get rotated() { return rotated() },
    destroy() {
      win.removeEventListener('resize', update)
      win.removeEventListener('orientationchange', update)
      doc.removeEventListener?.('fullscreenchange', onFullscreenChange)
      doc.removeEventListener?.('webkitfullscreenchange', onFullscreenChange)
      requested = 'auto'
      setRotation(false)
    },
  }
}

export function installOrientationController(win = window) {
  win.__XIAOCHAO_ORIENTATION__?.destroy()
  const controller = createOrientationController(win)
  win.__XIAOCHAO_ORIENTATION__ = controller
  return controller
}

/** Asks for an orientation; a no-op before the controller is installed. */
export function requestOrientation(mode, win = window) {
  win.__XIAOCHAO_ORIENTATION__?.request(mode)
}
