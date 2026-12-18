import assert from 'node:assert/strict'
import test from 'node:test'
import { computeDisplayBox } from './display-host.js'
import { createInputRouter, normalizeInputSettings } from './input-host.js'

test('input settings clamp opacity and fall back to supported values', () => {
  assert.deepEqual(normalizeInputSettings({ family: 'gamepad', layout: 'floating', opacity: 2, haptics: false }), {
    family: 'gamepad', layout: 'floating', opacity: 1, haptics: false,
  })
  assert.equal(normalizeInputSettings({ family: 'x', layout: 'x', opacity: 0 }).family, 'touch')
  assert.equal(normalizeInputSettings({ opacity: 0 }).opacity, 0.4)
})

test('keys are held once and flush releases every one', () => {
  const events = []
  const input = createInputRouter({ emit: (event) => events.push(event) })
  input.key('ArrowLeft', 'down')
  input.key('ArrowLeft', 'down')
  input.key('Space', 'down')
  assert.deepEqual(input.held().keys, ['ArrowLeft', 'Space'])
  input.flush()
  assert.deepEqual(input.held().keys, [])
  assert.deepEqual(events.filter((event) => event.phase === 'up').map((event) => event.code), ['ArrowLeft', 'Space'])
})

test('pointer coordinates go through the DisplayHost transform', () => {
  const display = computeDisplayBox({ container: { width: 400, height: 300 }, content: { width: 160, height: 144 } })
  const events = []
  const input = createInputRouter({ display, emit: (event) => events.push(event) })
  input.pointer({ x: display.left + display.width / 2, y: display.top + display.height / 2 }, { id: 7 })
  assert.ok(Math.abs(events[0].x - 0.5) < 0.001)
  assert.ok(Math.abs(events[0].y - 0.5) < 0.001)
  const back = input.toScreen({ x: 0.5, y: 0.5 })
  assert.ok(Math.abs(back.x - (display.left + display.width / 2)) < 0.001)
  input.pointer({ x: 0, y: 0 }, { id: 7, phase: 'up' })
  assert.deepEqual(input.held().pointers, [])
})

test('axes clamp and clear at zero', () => {
  const events = []
  const input = createInputRouter({ emit: (event) => events.push(event) })
  input.axis('left', -3)
  input.axis('right', 0.4)
  assert.deepEqual(input.held().axes, { left: -1, right: 0.4 })
  input.axis('left', 0)
  assert.deepEqual(input.held().axes, { right: 0.4 })
  input.flush()
  assert.deepEqual(input.held().axes, {})
  assert.deepEqual(events.filter((event) => event.type === 'axis' && event.value === 0).map((event) => event.name), ['left', 'right'])
})
test('the controller bridge forwards controls and flushes held sources on exit', async () => {
  const calls = []
  const controller = {
    press: (source, control, label) => calls.push(['press', source, control, label]),
    release: (source, control) => calls.push(['release', source, control]),
  }
  const { createControllerInputBridge } = await import('./input-host.js')
  const bridge = createControllerInputBridge(controller)
  bridge.press('t9:1', 'screen:up', '上')
  bridge.press('t9:2', 'screen:left')
  assert.equal(bridge.held().controls.length, 2)
  bridge.flush()
  assert.deepEqual(calls, [
    ['press', 't9:1', 'screen:up', '上'],
    ['press', 't9:2', 'screen:left', ''],
    ['release', 't9:1', 'screen:up'],
    ['release', 't9:2', 'screen:left'],
  ])
  assert.deepEqual(bridge.held().controls, [])
})
