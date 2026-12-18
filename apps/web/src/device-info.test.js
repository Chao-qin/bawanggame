import assert from 'node:assert/strict'
import test from 'node:test'
import { describeDevice, deviceSnapshot } from './device-info.js'

test('device rows describe the screen, input and storage without a user-agent string', () => {
  const rows = describeDevice({
    width: 390, height: 844, dpr: 3, coarse: true, touch: true, standalone: true, fullscreen: false,
    online: false, saveData: true, wasm: true, webgl2: true, persisted: true,
    storage: { usage: 64 * 1024 * 1024, quota: 2 * 1024 * 1024 * 1024 }, serviceWorker: true, host: false,
  })
  const byId = Object.fromEntries(rows.map((row) => [row.id, row]))
  assert.equal(byId.screen.value, '390 × 844')
  assert.match(byId.screen.detail, /像素比 3 · 纵向/)
  assert.equal(byId.input.value, '触屏为主')
  assert.equal(byId.network.value, '离线')
  assert.equal(byId.storage.value, '已用 64.0 MB / 可用 2.0 GB')
  assert.equal(byId.graphics.value, '可硬件加速')
  assert.equal(byId.offline.value, '已接管')
  assert.equal(byId.host.value, '浏览器页面')
  assert.doesNotMatch(JSON.stringify(rows), /Mozilla|Chrome|Safari|Android|iPhone/i)
})

test('a desktop browser with no storage API still renders rows', () => {
  const rows = describeDevice({ width: 1280, height: 720, dpr: 1, coarse: false, touch: false, online: true })
  const byId = Object.fromEntries(rows.map((row) => [row.id, row]))
  assert.equal(byId.screen.detail, '像素比 1 · 横向')
  assert.equal(byId.input.value, '指针为主')
  assert.equal(byId.input.detail, '没有触摸点')
  assert.equal(byId.storage.value, '读取中…')
  assert.equal(byId.offline.value, '未接管')
})

test('deviceSnapshot reads capabilities from the host objects', () => {
  const canvas = { getContext: (type) => (type === 'webgl2' ? {} : null) }
  const win = {
    innerWidth: 412, innerHeight: 915, devicePixelRatio: 2,
    matchMedia: (query) => ({ matches: query === '(pointer: coarse)' }),
    document: { createElement: () => canvas, fullscreenElement: null },
    WebAssembly: {},
  }
  const nav = { maxTouchPoints: 5, onLine: false, connection: { saveData: true }, serviceWorker: { controller: {} } }
  const snapshot = deviceSnapshot(win, nav, null)
  assert.equal(snapshot.coarse, true)
  assert.equal(snapshot.touch, true)
  assert.equal(snapshot.standalone, false)
  assert.equal(snapshot.online, false)
  assert.equal(snapshot.webgl2, true)
  assert.equal(snapshot.wasm, true)
  assert.equal(snapshot.host, false)
  assert.equal(snapshot.storageApi, null)
})