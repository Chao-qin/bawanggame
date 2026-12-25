import assert from 'node:assert/strict'
import test from 'node:test'
import { GAME_REFRESH_MESSAGE, installGameUnloadGuard, isReloadShortcut, reloadPage } from './refresh-guard.js'

function fakeWindow() {
  const listeners = new Map()
  let reloads = 0
  return {
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type) => listeners.delete(type),
    location: { reload: () => { reloads += 1 } },
    reloads: () => reloads,
    listeners,
  }
}

test('a mounted player warns before unloading and clears the guard on unmount', () => {
  const win = fakeWindow()
  const remove = installGameUnloadGuard(win)
  const event = { prevented: false, returnValue: undefined, preventDefault() { this.prevented = true } }
  assert.equal(win.listeners.get('beforeunload')(event), GAME_REFRESH_MESSAGE)
  assert.equal(event.prevented, true)
  assert.equal(event.returnValue, GAME_REFRESH_MESSAGE)
  remove()
  assert.equal(win.listeners.has('beforeunload'), false)
})

test('an explicit in-app reload skips the unload prompt', () => {
  const win = fakeWindow()
  const remove = installGameUnloadGuard(win)
  reloadPage(win)
  assert.equal(win.reloads(), 1)
  const event = { preventDefault() {} }
  assert.equal(win.listeners.get('beforeunload')(event), undefined)
  remove()
})

test('F5 and Ctrl/Cmd+R are caught as reload shortcuts, other keys are not', () => {
  const event = (key, extra = {}) => ({ key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, defaultPrevented: false, ...extra })
  assert.equal(isReloadShortcut(event('F5')), true)
  assert.equal(isReloadShortcut(event('r', { ctrlKey: true })), true)
  assert.equal(isReloadShortcut(event('r', { metaKey: true })), true)
  assert.equal(isReloadShortcut(event('r', { metaKey: true, shiftKey: true })), true)
  assert.equal(isReloadShortcut(event('r')), false)
  assert.equal(isReloadShortcut(event('F5', { altKey: true })), false)
  assert.equal(isReloadShortcut(event('F5', { defaultPrevented: true })), false)
  assert.equal(isReloadShortcut(event('w', { metaKey: true })), false)
  assert.equal(isReloadShortcut(null), false)
})
