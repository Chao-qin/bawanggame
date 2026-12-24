import assert from 'node:assert/strict'
import test from 'node:test'
import {
  allPeersReady, buttonMask, createSyncBuffer, frameSyncContent, HASH_INTERVAL, INPUT_DELAY_FRAMES, portMasks,
} from './netplay-frames.js'

test('libretro keys become a RetroPad bitmask and consoles keep their controller ports', () => {
  assert.equal(buttonMask(['KeyZ', 'ArrowLeft', 'Missing']), (1 << 8) | (1 << 6))
  // A real NES/Famicom has two controllers: the host keeps port 1 and every guest merges into port 2.
  assert.deepEqual(portMasks('nes', 'host', { host: 1 << 8, a: 1 << 8, b: 1 << 0 }), [1 << 8, (1 << 8) | 1])
  assert.deepEqual(portMasks('fds', 'host', { host: 0, guest: 1 << 6 }), [0, 1 << 6])
  // Game Boy / GBA cores expose one controller; all players merge into port 1.
  assert.deepEqual(portMasks('gba', 'host', { host: 1 << 8, a: 1 << 0 }), [(1 << 8) | 1, 0])
  assert.deepEqual(portMasks('gb', 'host', { host: 0, guest: 1 << 6 }), [1 << 6, 0])
})

test('content signatures differ by ROM, core, runtime or core build and reject malformed values', () => {
  const base = { system: 'nes', core: 'fceumm', runtime: '4.2.3', coreBuild: '2025-06-14', romSha256: 'a'.repeat(64) }
  const signature = frameSyncContent(base)
  assert.match(signature, /^1\|nes\|fceumm\|4\.2\.3\|2025-06-14\|a{64}$/)
  assert.notEqual(frameSyncContent(base), frameSyncContent({ ...base, romSha256: 'b'.repeat(64) }))
  assert.notEqual(frameSyncContent(base), frameSyncContent({ ...base, coreBuild: '2025-06-15' }))
  assert.equal(frameSyncContent({ ...base, romSha256: '' }), '')
  assert.equal(frameSyncContent({ ...base, runtime: 'a|b' }), '')
})

test('lockstep buffer waits for every peer input before a tick can run', () => {
  const buffer = createSyncBuffer({ localId: 'host', peers: ['host', 'guest'] })
  buffer.reset(0, 0)
  assert.equal(buffer.delay, INPUT_DELAY_FRAMES)
  for (let tick = 0; tick < INPUT_DELAY_FRAMES; tick += 1) assert.equal(buffer.localMask(tick), 0)
  for (let tick = 0; tick < INPUT_DELAY_FRAMES; tick += 1) assert.equal(buffer.masksAt(tick), null)
  buffer.receiveInput('guest', 0, 1 << 8)
  assert.deepEqual(buffer.masksAt(0), { host: 0, guest: 1 << 8 })
  assert.equal(buffer.masksAt(1), null)
  assert.equal(buffer.receiveInput('host', 0, 1), false)
  assert.equal(buffer.receiveInput('stranger', 0, 1), false)
  assert.equal(buffer.receiveInput('guest', -1, 1), false)
  buffer.schedule(INPUT_DELAY_FRAMES, 1 << 0)
  assert.equal(buffer.localMask(INPUT_DELAY_FRAMES), 1 << 0)
})

test('host readiness needs two players and every current peer ready', () => {
  const peers = [{ id: 'host', role: 'host' }, { id: 'a', role: 'guest' }, { id: 'b', role: 'guest' }]
  assert.equal(allPeersReady([{ id: 'host', role: 'host' }], ['host']), false)
  assert.equal(allPeersReady(peers, ['host', 'a']), false)
  assert.equal(allPeersReady(peers, ['host', 'a', 'b']), true)
  assert.equal(allPeersReady(peers.slice(0, 2), ['host', 'a', 'b']), true)
})

test('lockstep buffer rejects inputs and hashes far ahead of the current tick', () => {
  const buffer = createSyncBuffer({ localId: 'host', peers: ['host', 'guest'], delay: 2 })
  buffer.reset(0)
  buffer.tick = 100
  assert.equal(buffer.receiveInput('guest', 100, 1), true)
  assert.equal(buffer.receiveInput('guest', 1001, 1), false)
  buffer.recordHash(1001, 'host', 'a', 10)
  buffer.recordHash(1001, 'guest', 'b', 10)
  assert.equal(buffer.hashStatus(1001).status, 'wait')
})

test('hash agreement waits for peers and reports divergence', () => {
  const buffer = createSyncBuffer({ localId: 'host', peers: ['host', 'guest'], delay: 2 })
  buffer.reset(0)
  buffer.recordHash(0, 'host', 'abcd', 120)
  assert.equal(buffer.hashStatus(0).status, 'wait')
  buffer.recordHash(0, 'guest', 'abcd', 120)
  assert.equal(buffer.hashStatus(0).status, 'agree')
  buffer.recordHash(0, 'guest', 'abce', 120)
  assert.equal(buffer.hashStatus(0).status, 'mismatch')
  assert.equal(buffer.hashStatus(60).status, 'wait')
  assert.equal(HASH_INTERVAL, 30)
})
