import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createFlashSyncBuffer, FLASH_SYNC_DELAY } from './flash-sync-buffer.js'
import { readFlashEvents, readPlayMessage, readRoomGame } from './netplay.js'
import { FLASH_SYNC_BUILD, flashSignatureSha } from './flash-content.js'

test('flash room descriptors carry their kind, store code and content hash', () => {
  const sha = 'a'.repeat(64)
  assert.deepEqual(readRoomGame({
    kind: 'flash', file: 'gold-miner.swf', name: '黄金矿工', local: false, storeCode: '1gym-20m5-ttd3', sha256: sha,
  }), {
    kind: 'flash', file: 'gold-miner.swf', name: '黄金矿工', local: false, tab: 'flash', system: '', sha256: sha,
    storeCode: '1GYM-20M5-TTD3',
  })
  assert.deepEqual(readRoomGame({ kind: 'libretro', file: 'a.nes', name: '测试', system: 'nes', sha256: sha }), {
    kind: 'libretro', file: 'a.nes', name: '测试', local: false, system: 'nes', tab: 'nes', sha256: sha,
  })
  assert.equal(flashSignatureSha(`1|flash|ruffle|0.8.0|${FLASH_SYNC_BUILD}|${sha}`), sha)
  assert.equal(flashSignatureSha('bad'), '')
})

test('flash input events are bounded and validated', () => {
  assert.deepEqual(readFlashEvents([
    { k: 'key', a: 'down', c: 'KeyZ' },
    { k: 'pointer', a: 'move', x: 0.25, y: 0.75, id: 3 },
  ]), [
    { k: 'key', a: 'down', c: 'KeyZ' },
    { k: 'pointer', a: 'move', x: 0.25, y: 0.75, id: 3 },
  ])
  assert.equal(readFlashEvents([{ k: 'key', a: 'press', c: 'KeyZ' }]), null)
  assert.equal(readFlashEvents([{ k: 'pointer', a: 'down', x: 2, y: 0.5, id: 1 }]), null)
  assert.equal(readFlashEvents([{ k: 'pointer', a: 'down', x: 0.5, y: 0.5, id: 99 }]), null)
  assert.equal(readFlashEvents(Array.from({ length: 33 }, () => ({ k: 'key', a: 'down', c: 'KeyZ' }))), null)
  assert.equal(readPlayMessage('{"t":"input","from":"g","tick":4,"events":[{"k":"key","a":"down","c":"KeyZ"}],"round":0}')?.type, 'input')
  assert.equal(readPlayMessage('{"t":"input","from":"g","tick":4,"events":[{"k":"key","a":"up","c":"1bad"}],"round":0}'), null)
})

test('flash lockstep buffer waits for every peer and orders by peer id', () => {
  const buffer = createFlashSyncBuffer({ localId: 'host', peers: ['host', 'guest'], delay: FLASH_SYNC_DELAY })
  assert.equal(buffer.delay, FLASH_SYNC_DELAY)
  buffer.reset(0, [])
  assert.equal(buffer.eventsAt(0), null)
  buffer.receiveInput('guest', 0, [{ k: 'key', a: 'down', c: 'KeyZ' }])
  assert.deepEqual(buffer.eventsAt(0), {
    host: [],
    guest: [{ k: 'key', a: 'down', c: 'KeyZ' }],
  })
  assert.deepEqual(Object.keys(buffer.eventsAt(0)).sort(), ['guest', 'host'])
  assert.equal(buffer.receiveInput('host', 0, []), false)
  assert.equal(buffer.receiveInput('stranger', 0, []), false)
  assert.equal(buffer.receiveInput('guest', 901, []), false)
  buffer.schedule(FLASH_SYNC_DELAY, [{ k: 'pointer', a: 'down', x: 0.2, y: 0.3, id: 1 }])
  buffer.tick = 1
  assert.equal(buffer.receiveInput('guest', 0, []), false)
  assert.equal(buffer.receiveInput('guest', 1, []), true)
  assert.deepEqual(buffer.eventsAt(1), { host: [], guest: [] })
  assert.equal(buffer.eventsAt(2), null)
  buffer.recordHash(30, 'host', 'abc123', 0)
  assert.equal(buffer.hashStatus(30).status, 'wait')
  buffer.recordHash(30, 'guest', 'abc123', 0)
  assert.equal(buffer.hashStatus(30).status, 'agree')
  buffer.recordHash(30, 'guest', 'different', 0)
  assert.equal(buffer.hashStatus(30).status, 'mismatch')
})

test('the Flash player wires periodic state hashes and full replay resync', () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
  const hook = read('./runtime/useFlashSync.js')
  assert.match(hook, /api\.xiaochaoHash\(\)/)
  assert.match(hook, /recordHash\(tick, selfId\.current, hash, 0\)/)
  assert.match(hook, /t: 'resync'/)
  assert.match(hook, /setEpoch\(\(value\) => value \+ 1\)/)
  assert.match(hook, /runReplay/)
  assert.match(hook, /historyRef\.current\[tick\]/)
  const player = read('./runtime/FlashPlayer.jsx')
  assert.match(player, /sync\.epoch/)
})

test('the Flash player wires deterministic sync instead of video streaming', () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
  const player = read('./runtime/FlashPlayer.jsx')
  assert.match(player, /useFlashSync\(\{ game \}\)/)
  assert.match(player, /<FrameSyncPanel game=\{game\} sync=\{sync\} \/>/)
  assert.doesNotMatch(player, /FlashSharePanel/)
  assert.match(player, /xiaochaoSync: true/)
  const hook = read('./runtime/useFlashSync.js')
  assert.match(hook, /createFlashSyncBuffer/)
  assert.match(hook, /xiaochaoStep\(1\)/)
  assert.match(hook, /xiaochaoKey\?\./)
  assert.match(hook, /xiaochaoPointer\?\./)
  const app = read('./App.jsx')
  assert.match(app, /\(flashRoomPage \|\| frameRoomPage\) && <SubPage title="加入房间"/)
  const room = read('./components/FrameRoomPage.jsx')
  assert.match(room, /if \(info\.kind === 'flash'\) return resolveFlashRoomGame\(info\)/)
})
