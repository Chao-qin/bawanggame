import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

const source = readFileSync(new URL('./compat-vendor.js', import.meta.url), 'utf8')

function createEnvironment({ maxTouchPoints = 5 } = {}) {
  const arrays = new Map()
  let nextAddr = 1000
  const synths = []
  const sources = []
  const intervals = []
  const listeners = {}
  const canvas = {
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn) },
    captured: [],
    setPointerCapture(id) { this.captured.push(id) },
  }
  class FakeSynth {
    constructor() { this.log = []; this.playing = 0; synths.push(this) }
    loadMIDI(buffer) { this.log.push(['load', buffer.byteLength]) }
    setLoop(v) { this.log.push(['loop', v]) }
    setMasterVol(v) { this.log.push(['vol', v]) }
    playMIDI() { this.playing = 1; this.log.push(['play']) }
    stopMIDI() { this.playing = 0; this.log.push(['stop']) }
    getPlayStatus() { return { play: this.playing } }
    getAudioContext() { return { currentTime: this.now || 0 } }
  }
  const audio = {
    decoded: [],
    createBufferSource() {
      const src = { started: 0, stopped: 0, connect() {}, start() { this.started++ }, stop() { this.stopped++ } }
      sources.push(src)
      return src
    },
    createGain() { return { gain: { value: 1 }, connect() {} } },
    decodeAudioData(buf) {
      return new Promise((resolve, reject) => audio.decoded.push({ buf, resolve, reject }))
    },
    destination: {},
  }
  const env = {
    console: { warn() {}, log() {} },
    Math, Uint8Array, Int32Array, Promise, Error, RangeError,
    navigator: { maxTouchPoints },
    document: { getElementById: (id) => (id === 'canvas' ? canvas : null) },
    Native: {},
    NativeMap: new Map(),
    setNative(addr, obj) { env.NativeMap.set(addr, obj) },
    getHandle: (addr) => env.handles.get(addr),
    handles: new Map(),
    J2ME: {
      getArrayFromAddr: (addr) => arrays.get(addr),
      newIntArray(n) { const a = nextAddr++; arrays.set(a, new Int32Array(n)); return a },
    },
    asyncImpl(kind, promise) { env.lastAsync = promise },
    MIDP: { getEventPoint: (e) => ({ x: e.clientX, y: e.clientY }) },
    WebAudioTinySynth: FakeSynth,
    AudioContext: function () { return audio },
    setInterval(fn) { intervals.push(fn); return intervals.length },
    clearInterval() { intervals.length = 0 },
    stubProperties: {},
  }
  vm.runInNewContext(source, env)
  return {
    env, synths, sources, intervals, audio, canvas,
    byteArray(bytes) { const a = nextAddr++; arrays.set(a, Int8Array.from(bytes, (b) => (b << 24) >> 24)); return a },
    call(name, ...args) {
      env.lastAsync = null
      const result = env.Native[name](...args)
      return env.lastAsync ? env.lastAsync : result
    },
    tick() { intervals.slice().forEach((fn) => fn()) },
    pointer(type, pointerId, x, y, button = 0) {
      for (const fn of listeners[type] || []) fn({ type, pointerId, clientX: x, clientY: y, button, target: canvas })
    },
  }
}

const S = 'com/nokia/mid/sound/Sound.'
const OTT = '024A3A51D195CDD004001B20550590610560558550548540820849900000'.match(/../g).map((h) => parseInt(h, 16))
const MIDI = [...'MThd'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 6, 0, 0, 0, 1, 0, 96])
const WAV = [...'RIFF\0\0\0\0WAVEfmt '].map((c) => c.charCodeAt(0))

test('Sound accepts OTT and MIDI as FORMAT_TONE and WAV as FORMAT_WAV, rejects garbage', () => {
  const t = createEnvironment()
  assert.equal(t.call(S + 'nInitData.([BI)Z', 1, t.byteArray(OTT), 1), 1)
  assert.equal(t.call(S + 'nInitData.([BI)Z', 1, t.byteArray(MIDI), 1), 1)
  assert.equal(t.call(S + 'nInitData.([BI)Z', 1, t.byteArray(WAV), 5), 1)
  assert.equal(t.call(S + 'nInitData.([BI)Z', 1, t.byteArray([1, 2, 3]), 1), 0)
  assert.equal(t.call(S + 'nInitData.([BI)Z', 1, t.byteArray(OTT), 5), 0)
})

test('Sound playback ends after the loop count and releases the waiting thread', async () => {
  const t = createEnvironment()
  t.call(S + 'nInitData.([BI)Z', 1, t.byteArray(OTT), 1)
  t.call(S + 'nSetGain.(I)V', 1, 51)
  const id = t.call(S + 'nPlay.(I)I', 1, 2)
  const synth = t.synths[0]
  assert.deepEqual(synth.log.filter((e) => e[0] !== 'load'), [['stop'], ['loop', 0], ['vol', 0.1], ['play']])
  const done = t.call(S + 'nWaitEnd.(I)I', 1, id)
  assert.ok(done instanceof Promise)
  synth.playing = 0 // first pass over
  t.tick()
  assert.equal(synth.log.at(-1)[0], 'play') // second pass
  synth.playing = 0
  synth.playTime = 9 // last event scheduled, still sounding
  synth.now = 8.5
  t.tick()
  assert.equal(t.env.NativeMap.get(1).playing, true)
  synth.now = 9
  t.tick()
  assert.equal(await done, 0)
  assert.equal(t.call(S + 'nWaitEnd.(I)I', 1, id), 0) // no longer playing: returns at once
})

test('Sound loop 0 plays forever until stopped', async () => {
  const t = createEnvironment()
  t.call(S + 'nInitTone.(II)V', 1, 880, 200)
  const id = t.call(S + 'nPlay.(I)I', 1, 0)
  assert.deepEqual(t.synths[0].log.find((e) => e[0] === 'loop'), ['loop', 1])
  const done = t.call(S + 'nWaitEnd.(I)I', 1, id)
  t.tick()
  t.call(S + 'nStop.()V', 1)
  assert.equal(await done, 0)
  assert.equal(t.synths[0].playing, 0)
})

test('a second tone sound stops the first one (one sound per format)', async () => {
  const t = createEnvironment()
  t.call(S + 'nInitData.([BI)Z', 1, t.byteArray(OTT), 1)
  t.call(S + 'nInitData.([BI)Z', 2, t.byteArray(MIDI), 1)
  const first = t.call(S + 'nWaitEnd.(I)I', 1, t.call(S + 'nPlay.(I)I', 1, 0))
  const id2 = t.call(S + 'nPlay.(I)I', 2, 1)
  assert.equal(await first, 0)
  assert.equal(t.env.NativeMap.get(1).playing, false)
  assert.equal(t.env.NativeMap.get(2).playing, true)
  assert.ok(t.call(S + 'nWaitEnd.(I)I', 2, id2) instanceof Promise)
  assert.equal(t.synths.length, 1)
})

test('WAV sounds wait for decoding, loop through onended and honour the gain', async () => {
  const t = createEnvironment()
  t.call(S + 'nInitData.([BI)Z', 7, t.byteArray(WAV), 5)
  t.call(S + 'nSetGain.(I)V', 7, 255)
  const id = t.call(S + 'nPlay.(I)I', 7, 2)
  const done = t.call(S + 'nWaitEnd.(I)I', 7, id)
  assert.equal(t.sources.length, 0) // not decoded yet
  t.audio.decoded[0].resolve({ duration: 1 })
  await Promise.resolve()
  assert.equal(t.sources.length, 1)
  assert.equal(t.sources[0].loop, false)
  t.sources[0].onended()
  assert.equal(t.sources.length, 2)
  t.sources[1].onended()
  assert.equal(await done, 0)
})

test('a WAV decode that finishes after the sound was re-initialised is dropped', async () => {
  const t = createEnvironment()
  t.call(S + 'nInitData.([BI)Z', 7, t.byteArray(WAV), 5)
  t.call(S + 'nInitData.([BI)Z', 7, t.byteArray(WAV), 5)
  const done = t.call(S + 'nWaitEnd.(I)I', 7, t.call(S + 'nPlay.(I)I', 7, 1))
  t.audio.decoded[0].resolve({ old: true })
  t.audio.decoded[1].resolve({ old: false })
  await Promise.resolve()
  assert.equal(t.sources.length, 1)
  assert.equal(t.sources[0].buffer.old, false)
  t.sources[0].onended()
  assert.equal(await done, 0)
})

test('a WAV that fails to decode ends its playback', async () => {
  const t = createEnvironment()
  t.call(S + 'nInitData.([BI)Z', 7, t.byteArray(WAV), 5)
  const done = t.call(S + 'nWaitEnd.(I)I', 7, t.call(S + 'nPlay.(I)I', 7, 1))
  t.audio.decoded[0].reject(new Error('bad'))
  assert.equal(await done, 0)
})

test('release stops the sound and drops its data', async () => {
  const t = createEnvironment()
  t.call(S + 'nInitData.([BI)Z', 1, t.byteArray(OTT), 1)
  const done = t.call(S + 'nWaitEnd.(I)I', 1, t.call(S + 'nPlay.(I)I', 1, 0))
  t.call(S + 'nRelease.()V', 1)
  assert.equal(await done, 0)
  assert.equal(t.env.NativeMap.get(1).kind, null)
})

const M = 'com/nokia/mid/ui/multipointtouch/MultipointTouch.'

test('MultipointTouch reports each finger under its own id', async () => {
  const t = createEnvironment()
  assert.equal(t.call(M + 'getMaxPointers.()I'), 5)
  t.call(M + 'nStart.()V')
  t.call(M + 'nStart.()V') // listeners are added once
  const wait = t.call(M + 'nWait.()I')
  assert.ok(wait instanceof Promise)
  t.pointer('pointerdown', 11, 10, 20)
  assert.equal(await wait, 1)
  t.pointer('pointerdown', 12, 30, 40)
  t.pointer('pointermove', 12, 30, 40) // same point: no change
  t.pointer('pointermove', 12, 31, 42)
  assert.equal(t.call(M + 'nWait.()I'), 2)
  assert.deepEqual(Array.from(t.env.J2ME.getArrayFromAddr(t.call(M + 'nTake.()[I'))), [0, 1])
  assert.deepEqual([t.call(M + 'getState.(I)I', 0, 0), t.call(M + 'getX.(I)I', 0, 0), t.call(M + 'getY.(I)I', 0, 0)], [1, 10, 20])
  assert.deepEqual([t.call(M + 'getState.(I)I', 0, 1), t.call(M + 'getX.(I)I', 0, 1), t.call(M + 'getY.(I)I', 0, 1)], [3, 31, 42])
  t.pointer('pointerup', 11, 12, 22)
  assert.deepEqual(Array.from(t.env.J2ME.getArrayFromAddr(t.call(M + 'nTake.()[I'))), [0])
  assert.deepEqual([t.call(M + 'getState.(I)I', 0, 0), t.call(M + 'getX.(I)I', 0, 0)], [2, 12])
  t.pointer('pointerdown', 13, 50, 60) // reuses the free slot 0
  assert.equal(t.call(M + 'getX.(I)I', 0, 0), 50)
  t.pointer('pointercancel', 12, 0, 0)
  assert.equal(t.call(M + 'getState.(I)I', 0, 1), 2)
  assert.deepEqual(t.canvas.captured, [11, 12, 13])
  assert.equal(t.call(M + 'getState.(I)I', 0, 99), 2) // unknown ids are released
  assert.equal(t.env.stubProperties['com.nokia.mid.ui.multipointtouch.version'], '1.0')
})

test('MultipointTouch ignores extra fingers, other mouse buttons and unknown pointers', () => {
  const t = createEnvironment({ maxTouchPoints: 2 })
  t.call(M + 'nStart.()V')
  t.pointer('pointerdown', 1, 1, 1)
  t.pointer('pointerdown', 2, 2, 2)
  t.pointer('pointerdown', 3, 3, 3)
  t.pointer('pointerdown', 4, 3, 3, 2)
  t.pointer('pointermove', 9, 5, 5)
  assert.deepEqual(Array.from(t.env.J2ME.getArrayFromAddr(t.call(M + 'nTake.()[I'))), [0, 1])
  assert.equal(createEnvironment({ maxTouchPoints: 0 }).call(M + 'getMaxPointers.()I'), 1)
})

function fakeImage(t, w, h, pixels) {
  const data = new Uint8ClampedArray(w * h * 4)
  new Int32Array(data.buffer).set(pixels)
  const ctx = {
    canvas: { width: w, height: h },
    createImageData: (iw, ih) => ({ width: iw, height: ih, data: new Uint8ClampedArray(iw * ih * 4) }),
    getImageData: () => ({ data: new Uint8ClampedArray(data) }),
    putImageData(img, x, y) {
      const src = new Int32Array(img.data.buffer), dst = new Int32Array(data.buffer)
      for (let r = 0; r < img.height; r++) for (let c = 0; c < img.width; c++) dst[(y + r) * w + x + c] = src[r * img.width + c]
    },
  }
  const info = { context: ctx, pixels: new Int32Array(pixels) }
  t.env.handles.set(500, { imageData: 600 })
  t.env.NativeMap.set(600, info)
  return { info, read: () => Array.from(new Int32Array(data.buffer)) }
}

test('Siemens mirror flips at the horizontal and the vertical axis', () => {
  const t = createEnvironment()
  const img = fakeImage(t, 3, 2, [1, 2, 3, 4, 5, 6])
  t.call('com/siemens/mp/ui/Image.nMirror.(Ljavax/microedition/lcdui/Image;Z)V', 0, 500, 1)
  assert.deepEqual(img.read(), [4, 5, 6, 1, 2, 3])
  assert.equal(img.info.pixels, null)
  t.call('com/siemens/mp/ui/Image.nMirror.(Ljavax/microedition/lcdui/Image;Z)V', 0, 500, 0)
  assert.deepEqual(img.read(), [6, 5, 4, 3, 2, 1])
})

test('Siemens setPixelColor writes ARGB including transparency', () => {
  const t = createEnvironment()
  const img = fakeImage(t, 2, 2, [0, 0, 0, 0])
  t.call('com/siemens/mp/lcdui/Image.nSetPixel.(Ljavax/microedition/lcdui/Image;III)V', 0, 500, 1, 1, 0x80112233 | 0)
  const rgba = new Uint8Array(Int32Array.from(img.read()).buffer).slice(12, 16)
  assert.deepEqual(Array.from(rgba), [0x11, 0x22, 0x33, 0x80])
  assert.equal(img.info.pixels, null)
})
