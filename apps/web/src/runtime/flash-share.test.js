import assert from 'node:assert/strict'
import test from 'node:test'
import { canShareFlash, flashIceServers, keyMessage, readKeyMessage, ruffleCanvas } from './flash-share.js'

test('the keyboard channel only accepts bounded key messages', () => {
  assert.deepEqual(readKeyMessage(keyMessage('down', 'KeyX')), { action: 'down', code: 'KeyX' })
  assert.deepEqual(readKeyMessage(keyMessage('up', 'ArrowLeft')), { action: 'up', code: 'ArrowLeft' })
  assert.equal(readKeyMessage('{"type":"key","action":"press","code":"KeyX"}'), null)
  assert.equal(readKeyMessage('{"type":"key","action":"down","code":123}'), null)
  assert.equal(readKeyMessage('{"type":"key","action":"down","code":"' + 'x'.repeat(41) + '"}'), null)
  assert.equal(readKeyMessage('not json'), null)
})

test('the share surface is discovered inside the player shadow root', () => {
  const previous = globalThis.RTCPeerConnection
  globalThis.RTCPeerConnection = class {}
  assert.equal(ruffleCanvas(null), null)
  const canvas = { captureStream: () => ({ getVideoTracks: () => [{}] }) }
  const player = { shadowRoot: { querySelector: (selector) => (selector === 'canvas' ? canvas : null) } }
  assert.equal(ruffleCanvas(player), canvas)
  assert.equal(canShareFlash(player), true)
  assert.equal(canShareFlash({ shadowRoot: null }), false)
  if (previous) globalThis.RTCPeerConnection = previous
  else delete globalThis.RTCPeerConnection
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
