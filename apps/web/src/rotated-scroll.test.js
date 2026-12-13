import test from 'node:test'
import assert from 'node:assert/strict'
import { installTurnedScroll, turnedScroller } from './rotated-scroll.js'

// A tiny element chain with the computed overflow the drag looks at.
function chain(overflows) {
  const body = { parentElement: null }
  const popup = { parentElement: body, closest: () => popup, scrollWidth: 0, clientWidth: 0, scrollHeight: 0, clientHeight: 0 }
  const elements = [popup]
  for (const [overflowX, overflowY, width, client] of [...overflows].reverse()) {
    const el = { parentElement: elements[0], closest: () => popup, scrollWidth: width, clientWidth: client, scrollHeight: width, clientHeight: client, overflowX, overflowY }
    elements.unshift(el)
  }
  const styles = new Map(elements.map((el) => [el, { overflowX: el.overflowX || 'hidden', overflowY: el.overflowY || 'visible' }]))
  return { body, popup, target: elements[0], view: { getComputedStyle: (el) => styles.get(el) } }
}

test('the nearest vertical scroller inside a popup takes the drag', () => {
  const { target, view } = chain([['hidden', 'visible', 0, 0], ['hidden', 'auto', 900, 300]])
  assert.equal(turnedScroller(target, view)?.scrollHeight, 900)
})

test('a horizontal list under the finger keeps its own gesture', () => {
  const { target, view } = chain([['auto', 'hidden', 600, 300], ['hidden', 'auto', 900, 300]])
  assert.equal(turnedScroller(target, view), null)
})

test('a touch outside a popup is not taken', () => {
  const { target, view } = chain([['hidden', 'auto', 900, 300]])
  target.closest = () => null
  assert.equal(turnedScroller(target, view), null)
})

test('a drag on a turned page scrolls the sheet, and only while the page is turned', () => {
  const listeners = new Map()
  const doc = {
    documentElement: { dataset: { forcedRotation: 'cw' } },
    body: {},
    addEventListener(type, fn) { listeners.set(type, fn) },
    removeEventListener(type) { listeners.delete(type) },
  }
  const { target, view } = chain([['hidden', 'visible', 0, 0], ['hidden', 'auto', 900, 300]])
  const scroller = turnedScroller(target, view)
  scroller.scrollTop = 40
  const cleanup = installTurnedScroll({ document: doc, getComputedStyle: view.getComputedStyle })
  let prevented = 0
  const touch = (type, screenX, clientY = 0) => {
    const event = { target, touches: type === 'touchend' ? [] : [{ screenX, clientY }], cancelable: true, preventDefault() { prevented++ } }
    listeners.get(type)(event)
  }
  touch('touchstart', 100)
  touch('touchmove', 130)
  assert.equal(scroller.scrollTop, 70, 'a rightward finger scrolls the turned sheet down')
  assert.equal(prevented, 1)
  touch('touchmove', 102)
  assert.equal(scroller.scrollTop, 42, 'a small correction follows the finger, not the last position')
  touch('touchend', 0)

  doc.documentElement.dataset.forcedRotation = undefined
  touch('touchstart', 100)
  touch('touchmove', 200)
  assert.equal(scroller.scrollTop, 42, 'an upright page keeps the browser’s own scrolling')
  cleanup()
  assert.equal(listeners.size, 0)
})

test('the drag reads screenX, which Android Chrome keeps, not the remapped clientY it drops between listeners', () => {
  const listeners = new Map()
  const doc = {
    documentElement: { dataset: { forcedRotation: 'cw' } },
    body: {},
    addEventListener(type, fn) { listeners.set(type, fn) },
    removeEventListener(type) { listeners.delete(type) },
  }
  const { target, view } = chain([['hidden', 'visible', 0, 0], ['hidden', 'auto', 900, 300]])
  const scroller = turnedScroller(target, view)
  scroller.scrollTop = 0
  installTurnedScroll({ document: doc, getComputedStyle: view.getComputedStyle })
  // The document listener gets the physical touch: clientY stays put through a sideways drag, screenX moves.
  const event = (type, screenX) => ({ target, touches: [{ screenX, clientY: 200 }], cancelable: true, preventDefault() {} })
  listeners.get('touchstart')(event('touchstart', 100))
  listeners.get('touchmove')(event('touchmove', 160))
  assert.equal(scroller.scrollTop, 60)
})

test('the layout points stashed on the event by orientation.js win when screenX is unusable', () => {
  const listeners = new Map()
  const doc = {
    documentElement: { dataset: { forcedRotation: 'cw' } },
    body: {},
    addEventListener(type, fn) { listeners.set(type, fn) },
    removeEventListener(type) { listeners.delete(type) },
  }
  const { target, view } = chain([['hidden', 'visible', 0, 0], ['hidden', 'auto', 900, 300]])
  const scroller = turnedScroller(target, view)
  scroller.scrollTop = 0
  installTurnedScroll({ document: doc, getComputedStyle: view.getComputedStyle })
  // The WebView reports screenX as 0 for every touch and its document listener only sees the physical clientY; the
  // event stash carries the layout axis.
  const event = (type, y) => ({
    target,
    touches: [{ screenX: 0, clientY: 200 }],
    __xiaochaoLayoutTouches: [{ clientX: 0, clientY: y }],
    cancelable: true,
    preventDefault() {},
  })
  listeners.get('touchstart')(event('touchstart', 100))
  listeners.get('touchmove')(event('touchmove', 60))
  assert.equal(scroller.scrollTop, 40)
})

test('a fullscreen browser that retargets the touch to #root still finds the sheet scroller', () => {
  const listeners = new Map()
  const root = {}
  const doc = {
    documentElement: { dataset: { forcedRotation: 'cw' } },
    body: {},
    getElementById: () => root,
    elementFromPoint: () => target,
    addEventListener(type, fn) { listeners.set(type, fn) },
    removeEventListener(type) { listeners.delete(type) },
  }
  const { target, view } = chain([['hidden', 'visible', 0, 0], ['hidden', 'auto', 900, 300]])
  const scroller = turnedScroller(target, view)
  scroller.scrollTop = 0
  installTurnedScroll({ document: doc, getComputedStyle: view.getComputedStyle })
  const event = (type, y) => ({
    target: root,
    touches: [{ clientY: 200 }],
    __xiaochaoLayoutTouches: [{ clientX: 100, clientY: y }],
    cancelable: true,
    preventDefault() {},
  })
  listeners.get('touchstart')(event('touchstart', 100))
  listeners.get('touchmove')(event('touchmove', 60))
  assert.equal(scroller.scrollTop, 40)
})

test('without screenX the drag falls back to the remapped clientY', () => {
  const listeners = new Map()
  const doc = {
    documentElement: { dataset: { forcedRotation: 'cw' } },
    body: {},
    addEventListener(type, fn) { listeners.set(type, fn) },
    removeEventListener(type) { listeners.delete(type) },
  }
  const { target, view } = chain([['hidden', 'visible', 0, 0], ['hidden', 'auto', 900, 300]])
  const scroller = turnedScroller(target, view)
  scroller.scrollTop = 50
  installTurnedScroll({ document: doc, getComputedStyle: view.getComputedStyle })
  const event = (type, clientY) => ({ target, touches: [{ clientY }], cancelable: true, preventDefault() {} })
  listeners.get('touchstart')(event('touchstart', 100))
  listeners.get('touchmove')(event('touchmove', 80))
  assert.equal(scroller.scrollTop, 70)
})
