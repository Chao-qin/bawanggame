import assert from 'node:assert/strict'
import test from 'node:test'
import { applyFrameStatus, clearFrameFailure, FRAME_STATUS_FLAGS } from './runtime/frame-status.js'

function classList() {
  const names = new Set()
  return {
    add: (name) => names.add(name),
    remove: (name) => names.delete(name),
    toggle: (name, active) => active ? names.add(name) : names.delete(name),
    has: (name) => names.has(name),
    values: () => [...names],
  }
}

test('frame boot and failure flags hide the parent chrome', () => {
  const classes = classList()
  assert.equal(applyFrameStatus(classes, 'runtimeFailed', true), FRAME_STATUS_FLAGS.runtimeFailed)
  assert.equal(classes.has('runtimeFrameFailed'), true)
  applyFrameStatus(classes, 'runtimeFailed', false)
  assert.equal(classes.has('runtimeFrameFailed'), false)

  applyFrameStatus(classes, 'runtimeStarting', true)
  assert.equal(classes.has('runtimeFrameStarting'), true)
  assert.equal(applyFrameStatus(classes, 'unknown', true), null)
  assert.equal(applyFrameStatus(classes, '__proto__', true), null)
  assert.equal(applyFrameStatus(classes, 'constructor', true), null)
})

test('a retrying boot clears the stale failure flag', () => {
  const classes = classList()
  applyFrameStatus(classes, 'runtimeFailed', true)
  // The retry reloads the iframe: no React cleanup runs, so starting must clear failure for it.
  applyFrameStatus(classes, 'runtimeStarting', true)
  assert.equal(classes.has('runtimeFrameFailed'), false)
  assert.equal(classes.has('runtimeFrameStarting'), true)
  applyFrameStatus(classes, 'runtimeStarting', false)
  assert.equal(classes.has('runtimeFrameStarting'), false)
})

test('a ready frame also clears a failure left by the previous document', () => {
  const classes = classList()
  applyFrameStatus(classes, 'runtimeFailed', true)
  clearFrameFailure(classes)
  assert.equal(classes.has('runtimeFrameFailed'), false)
})