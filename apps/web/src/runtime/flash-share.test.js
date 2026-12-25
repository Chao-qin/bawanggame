import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  acquireShareStream,
  canRelayFlash,
  canShareFlash,
  FLASH_FRAME_VIDEO,
  flashFrameMessage,
  flashIceServers,
  keyMessage,
  parseFlashFrame,
  readInputMessage,
  pointerMessage,
  readKeyMessage,
  ruffleCanvas,
} from './flash-share.js'

test('the keyboard channel only accepts bounded key messages', () => {
  assert.deepEqual(readKeyMessage(keyMessage('down', 'KeyX')), { action: 'down', code: 'KeyX' })
  assert.deepEqual(readKeyMessage(keyMessage('up', 'ArrowLeft')), { action: 'up', code: 'ArrowLeft' })
  assert.equal(readKeyMessage('{"type":"key","action":"press","code":"KeyX"}'), null)
  assert.equal(readKeyMessage('{"type":"key","action":"down","code":123}'), null)
  assert.equal(readKeyMessage('{"type":"key","action":"down","code":"' + 'x'.repeat(41) + '"}'), null)
  assert.equal(readKeyMessage('not json'), null)
  assert.deepEqual(readInputMessage(pointerMessage('down', 0.25, 0.5)), { type: 'pointer', action: 'down', x: 0.25, y: 0.5 })
  assert.deepEqual(readInputMessage(pointerMessage('move', 2, -1)), { type: 'pointer', action: 'move', x: 1, y: 0 })
  assert.deepEqual(readInputMessage(keyMessage('down', 'KeyX')), { type: 'key', action: 'down', code: 'KeyX' })
  assert.equal(readInputMessage('{"type":"pointer","action":"press","x":0.2,"y":0.2}'), null)
  assert.equal(readInputMessage('not json'), null)
})

test('the share surface is discovered inside the player shadow root', () => {
  const previous = globalThis.RTCPeerConnection
  globalThis.RTCPeerConnection = class {}
  assert.equal(ruffleCanvas(null), null)
  const canvas = { captureStream: () => ({ getVideoTracks: () => [{}] }) }
  const player = { shadowRoot: { querySelector: (selector) => (selector === 'canvas' ? canvas : null) } }
  assert.equal(ruffleCanvas(player), canvas)
  assert.equal(canShareFlash(player), true)
  assert.equal(canRelayFlash(player), true)
  assert.equal(canShareFlash({ shadowRoot: null }), false)
  assert.equal(canRelayFlash({ shadowRoot: null }), false)
  if (previous) globalThis.RTCPeerConnection = previous
  else delete globalThis.RTCPeerConnection
  // A canvas without captureStream can still use the WS relay fallback.
  const relayPlayer = { shadowRoot: { querySelector: (selector) => (selector === 'canvas' ? { width: 640, height: 480 } : null) } }
  assert.equal(canShareFlash(relayPlayer), false)
  assert.equal(canRelayFlash(relayPlayer), true)
})

test('WS fallback frames carry a kind header and reject malformed payloads', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff])
  const frame = flashFrameMessage(jpeg)
  assert.equal(frame[0], FLASH_FRAME_VIDEO)
  const parsed = parseFlashFrame(frame.buffer)
  assert.equal(parsed.kind, FLASH_FRAME_VIDEO)
  assert.deepEqual([...parsed.payload], [0xff, 0xd8, 0xff])
  const offset = new Uint8Array([9, 1, 0xff, 0xd8])
  assert.deepEqual([...parseFlashFrame(offset.subarray(1)).payload], [0xff, 0xd8])
  assert.equal(parseFlashFrame(new ArrayBuffer(0)), null)
  assert.equal(parseFlashFrame(new Uint8Array([FLASH_FRAME_VIDEO])), null)
  assert.equal(parseFlashFrame(new Uint8Array([2, 1, 2])), null)
  assert.equal(parseFlashFrame('not binary'), null)
})

test('ICE defaults can be replaced by a deployment list', () => {
  const previous = globalThis.__XIAOCHAO_ICE_SERVERS__
  try {
    delete globalThis.__XIAOCHAO_ICE_SERVERS__
    assert.deepEqual(flashIceServers(), [{ urls: 'stun:stun.l.google.com:19302' }])
    globalThis.__XIAOCHAO_ICE_SERVERS__ = [{ urls: 'turn:turn.example.com', username: 'u', credential: 'p' }]
    assert.equal(flashIceServers()[0].urls, 'turn:turn.example.com')
  } finally {
    if (previous) globalThis.__XIAOCHAO_ICE_SERVERS__ = previous
    else delete globalThis.__XIAOCHAO_ICE_SERVERS__
  }
})

test('late and duplicate room captures are stopped instead of leaking', async () => {
  let finish
  let open = true
  let stopped = 0
  const current = { current: null }
  const pending = acquireShareStream(current, () => open, () => new Promise((resolve) => { finish = resolve }))
  open = false
  finish({ getTracks: () => [{ stop: () => { stopped += 1 } }] })
  assert.equal(await pending, null)
  assert.equal(stopped, 1)
  assert.equal(current.current, null)
  open = true
  const existing = { getTracks: () => [] }
  const duplicate = acquireShareStream(current, () => open, () => new Promise((resolve) => { finish = resolve }))
  current.current = existing
  finish({ getTracks: () => [{ stop: () => { stopped += 1 } }] })
  assert.equal(await duplicate, existing)
  assert.equal(stopped, 2)
})

test('the host replays guest pointers onto the Ruffle canvas inside the shadow root', () => {
  const source = readFileSync(new URL('./FlashSharePanel.jsx', import.meta.url), 'utf8')
  assert.match(source, /const target = ruffleCanvas\(playerElement\) \|\| playerElement/)
  assert.match(source, /const rect = target\.getBoundingClientRect\(\)/)
  assert.match(source, /target\.dispatchEvent\(event\)/)
  assert.doesNotMatch(source, /const rect = playerElement\.getBoundingClientRect\(\)/)
})
