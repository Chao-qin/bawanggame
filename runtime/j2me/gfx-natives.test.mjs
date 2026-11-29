import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import vm from 'node:vm'

// Runs kernel/midp/gfx.js against a small software canvas: enough of the 2D context for the natives under test,
// pixel-exact for 90-degree transforms and fully opaque or fully transparent drawing.

const gfxSource = readFileSync(new URL('./kernel/midp/gfx.js', import.meta.url), 'utf8')
const wabt = await createRequire(new URL('./kernel/package.json', import.meta.url))('wabt')()
const pixelsWasm = (() => {
  const module = wabt.parseWat('pixels.wat', readFileSync(new URL('./kernel/wasm/pixels.wat', import.meta.url), 'utf8'))
  try {
    module.validate()
    return module.toBinary({}).buffer.slice()
  } finally {
    module.destroy()
  }
})()

class FakeImageData {
  constructor(a, b, c) {
    if (typeof a === 'number') {
      this.width = a
      this.height = b
      this.data = new Uint8ClampedArray(a * b * 4)
    } else {
      this.data = a
      this.width = b
      this.height = c ?? a.length / 4 / b
    }
  }
}

function parseColor(css) {
  const m = /^rgba?\(([^)]*)\)$/.exec(String(css).replace(/\s/g, ''))
  if (!m) throw new Error('unsupported colour ' + css)
  const [r, g, b, a = 1] = m[1].split(',').map(Number)
  return [r, g, b, Math.round(a * 255)]
}

const IDENTITY = [1, 0, 0, 1, 0, 0]
function multiply([a, b, c, d, e, f], [A, B, C, D, E, F]) {
  return [a * A + c * B, b * A + d * B, a * C + c * D, b * C + d * D, a * E + c * F + e, b * E + d * F + f]
}
function apply(m, x, y) {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
}
function invert([a, b, c, d, e, f]) {
  const det = a * d - b * c
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det]
}

class FakeContext {
  constructor(canvas, env) {
    this.canvas = canvas
    this.env = env
    this.reset()
  }
  reset() {
    this.m = IDENTITY
    this.clipBox = null
    this.fillStyle = this.strokeStyle = '#000'
    this.font = ''
    this.textAlign = 'start'
    this.stack = []
    this.path = []
  }
  save() {
    this.stack.push({ m: this.m, clipBox: this.clipBox, fillStyle: this.fillStyle, strokeStyle: this.strokeStyle, font: this.font })
  }
  restore() {
    const s = this.stack.pop()
    if (s) Object.assign(this, s)
  }
  translate(x, y) { this.m = multiply(this.m, [1, 0, 0, 1, x, y]) }
  scale(x, y) { this.m = multiply(this.m, [x, 0, 0, y, 0, 0]) }
  rotate(angle) {
    const c = Math.round(Math.cos(angle)), s = Math.round(Math.sin(angle))
    this.m = multiply(this.m, [c, s, -s, c, 0, 0])
  }
  // Device-space box of a user-space rectangle.
  box(x, y, w, h) {
    const p = [apply(this.m, x, y), apply(this.m, x + w, y + h)]
    return [Math.min(p[0][0], p[1][0]), Math.min(p[0][1], p[1][1]), Math.max(p[0][0], p[1][0]), Math.max(p[0][1], p[1][1])]
  }
  beginPath() { this.path = [] }
  rect(x, y, w, h) { this.path.push(this.box(x, y, w, h)) }
  clip() {
    const [x1, y1, x2, y2] = this.path[this.path.length - 1]
    const c = this.clipBox || [0, 0, this.canvas.width, this.canvas.height]
    this.clipBox = [Math.max(x1, c[0]), Math.max(y1, c[1]), Math.min(x2, c[2]), Math.min(y2, c[3])]
  }
  moveTo() { this.env.strokes++ }
  lineTo() {}
  closePath() {}
  stroke() {}
  fill() {}
  fillText() {}
  measureText(text) { return { width: text.length * 8 } }
  // Calls visit(px, py) for each device pixel whose centre lies in the device box, inside the clip and canvas.
  eachPixel([x1, y1, x2, y2], visit) {
    const c = this.clipBox || [0, 0, this.canvas.width, this.canvas.height]
    for (let py = Math.max(0, Math.ceil(y1 - 0.5), Math.ceil(c[1] - 0.5)); py < Math.min(this.canvas.height, c[3]); py++) {
      if (py + 0.5 >= y2) break
      for (let px = Math.max(0, Math.ceil(x1 - 0.5), Math.ceil(c[0] - 0.5)); px < Math.min(this.canvas.width, c[2]); px++) {
        if (px + 0.5 >= x2) break
        visit(px, py)
      }
    }
  }
  blend(px, py, [r, g, b, a]) {
    const d = this.canvas.data, o = (py * this.canvas.width + px) * 4
    if (a === 255 || d[o + 3] === 0) { d.set([r, g, b, a], o); return }
    if (a === 0) return
    const sa = a / 255, da = d[o + 3] / 255, oa = sa + da * (1 - sa)
    for (let k = 0; k < 3; k++) d[o + k] = Math.round(([r, g, b][k] * sa + d[o + k] * da * (1 - sa)) / oa)
    d[o + 3] = Math.round(oa * 255)
  }
  fillRect(x, y, w, h) {
    const colour = parseColor(this.fillStyle)
    this.eachPixel(this.box(x, y, w, h), (px, py) => this.blend(px, py, colour))
  }
  drawImage(src, sx, sy, sw, sh, dx, dy, dw, dh) {
    if (arguments.length === 3) { dx = sx; dy = sy; sx = sy = 0; sw = dw = src.width; sh = dh = src.height }
    const inverse = invert(this.m)
    this.eachPixel(this.box(dx, dy, dw, dh), (px, py) => {
      const [u, v] = apply(inverse, px + 0.5, py + 0.5)
      const x = Math.floor(sx + (u - dx) * sw / dw), y = Math.floor(sy + (v - dy) * sh / dh)
      if (x < sx || y < sy || x >= sx + sw || y >= sy + sh) return
      const o = (y * src.width + x) * 4
      this.blend(px, py, Array.from(src.data.subarray(o, o + 4)))
    })
  }
  createImageData(w, h) { return new FakeImageData(w, h) }
  getImageData(x, y, w, h) {
    const out = new FakeImageData(w, h)
    for (let r = 0; r < h; r++) {
      for (let c = 0; c < w; c++) {
        const o = ((y + r) * this.canvas.width + x + c) * 4
        out.data.set(this.canvas.data.subarray(o, o + 4), (r * w + c) * 4)
      }
    }
    return out
  }
  putImageData(image, x, y) {
    this.env.puts.push(new Int32Array(image.data.slice().buffer))
    for (let r = 0; r < image.height; r++) {
      const o = ((y + r) * this.canvas.width + x) * 4
      this.canvas.data.set(image.data.subarray(r * image.width * 4, (r + 1) * image.width * 4), o)
    }
  }
}

class FakeCanvas {
  constructor(env, width = 300, height = 150) {
    this.env = env
    this.context = null
    this.resize(width, height)
  }
  resize(width, height) {
    this._width = width
    this._height = height
    this.data = new Uint8ClampedArray(width * height * 4)
    if (this.context) this.context.reset()
  }
  get width() { return this._width }
  set width(value) { this.resize(value, this._height) }
  get height() { return this._height }
  set height(value) { this.resize(this._width, value) }
  getContext() { return this.context ||= new FakeContext(this, this.env) }
  addEventListener() {}
}

// Loads gfx.js. wasm: true serves bld/pixels.wasm and counts its calls; false makes the fetch fail (JS fallback).
async function loadGfx({ wasm = false, emoji = null, strings = {}, screen = [240, 320] } = {}) {
  const env = { puts: [], strokes: 0, wasmCalls: 0, warnings: [], vibration: [] }
  const handles = new Map(), arrays = new Map()
  let next = 16
  const Native = {}, NativeMap = new Map()
  let instantiated = Promise.resolve()
  const context = {
    inBrowser: true,
    console: { ...console, warn: (m) => env.warnings.push(m) },
    document: { createElement: () => new FakeCanvas(env), currentScript: null, addEventListener() {} },
    ImageData: FakeImageData,
    config: {},
    release: true,
    U: 0,
    emoji: emoji || { loaded: false, loading: true },
    GameVibration: { start: (ms, level) => env.vibration.push([ms, level]), stop: () => env.vibration.push('stop') },
    util: { rgbaToCSS: (r, g, b, a) => `rgba(${r},${g},${b},${a})` },
    Native,
    NativeMap,
    setNative: (addr, value) => NativeMap.set(addr, value),
    getHandle: (addr) => handles.get(addr),
    addUnimplementedNative() {},
    CLASSES: { loadClass: () => ({ getMethodByNameString: () => ({}) }) },
    $: {
      newIllegalArgumentException: (m) => new Error('IllegalArgumentException: ' + m),
      newNullPointerException: (m) => new Error('NullPointerException: ' + m),
    },
    J2ME: {
      Constants: { NULL: 0 },
      preemptionLockLevel: 0,
      getArrayFromAddr: (addr) => (addr === 0 ? null : arrays.get(addr)),
      fromStringAddr: (addr) => strings[addr],
      allocUncollectableObject: () => alloc({}),
      getLinkedMethod: () => (addr) => Native['javax/microedition/lcdui/Font.init.(III)V'](addr, 0, 0, 0),
    },
    WebAssembly: {
      instantiate(bytes) {
        instantiated = WebAssembly.instantiate(bytes).then(({ instance }) => ({
          instance: {
            exports: {
              memory: instance.exports.memory,
              argbToAbgr: (...args) => { env.wasmCalls++; return instance.exports.argbToAbgr(...args) },
            },
          },
        }))
        return instantiated
      },
    },
    fetch: () => (wasm
      ? Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(pixelsWasm.slice()) })
      : Promise.reject(new Error('offline'))),
  }
  context.MIDP = { deviceContext: new FakeCanvas(env, screen[0], screen[1]).getContext() }
  function alloc(object) {
    const addr = next++
    handles.set(addr, object)
    return addr
  }
  vm.createContext(context)
  vm.runInContext(gfxSource, context, { filename: 'gfx.js' })
  // Let the fetch and instantiation settle.
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve))
  await instantiated.catch(() => {})
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve))

  const call = (name, ...args) => Native[name](...args)
  return {
    env,
    call,
    array(typed) {
      const addr = alloc({})
      arrays.set(addr, typed)
      return addr
    },
    alloc,
    nativeOf: (addr) => NativeMap.get(addr),
    // A mutable image (white, as Image.createImage makes it) with a Graphics drawing on it.
    image(width, height) {
      const imageData = alloc({})
      call('javax/microedition/lcdui/ImageDataFactory.createMutableImageData.(Ljavax/microedition/lcdui/ImageData;II)V', 0, imageData, width, height)
      const image = alloc({ imageData, width, height })
      const graphics = alloc({})
      call('javax/microedition/lcdui/Graphics.initImage0.(Ljavax/microedition/lcdui/Image;)V', graphics, image)
      return { image, imageData, graphics, canvas: NativeMap.get(imageData).context.canvas, direct: alloc({ graphics }) }
    },
  }
}

// Canvas pixels as 0xAARRGGBB numbers, row by row.
function argbPixels(canvas) {
  const out = []
  for (let i = 0; i < canvas.width * canvas.height; i++) {
    const [r, g, b, a] = canvas.data.subarray(i * 4, i * 4 + 4)
    out.push((a << 24 | r << 16 | g << 8 | b) >>> 0)
  }
  return out
}
function setArgbPixels(canvas, pixels) {
  pixels.forEach((p, i) => canvas.data.set([p >>> 16 & 255, p >>> 8 & 255, p & 255, p >>> 24], i * 4))
}

const WHITE = 0xffffffff, RED = 0xffff0000

test('drawLine covers both end points, including a single point', async () => {
  const gfx = await loadGfx()
  const { graphics, canvas } = gfx.image(8, 8)
  gfx.call('javax/microedition/lcdui/Graphics.setColor.(I)V', graphics, 0xff0000)
  const drawLine = (...a) => gfx.call('javax/microedition/lcdui/Graphics.drawLine.(IIII)V', graphics, ...a)
  drawLine(2, 3, 2, 3)
  drawLine(4, 1, 1, 1)
  drawLine(6, 5, 6, 2)
  gfx.call('javax/microedition/lcdui/Graphics.translate.(II)V', graphics, 1, 6)
  drawLine(0, 1, 0, 1)
  const red = new Set(['2,3', '1,1', '2,1', '3,1', '4,1', '6,2', '6,3', '6,4', '6,5', '1,7'])
  argbPixels(canvas).forEach((p, i) => {
    const key = (i % 8) + ',' + Math.floor(i / 8)
    assert.equal(p, red.has(key) ? RED : WHITE, key)
  })
  assert.equal(gfx.env.strokes, 0, 'straight lines and points are filled, not stroked')
  drawLine(0, 0, 3, 2)
  assert.equal(gfx.env.strokes, 1, 'diagonal lines are still stroked')
})

// Nokia UI API: the counter-clockwise rotation first, then the vertical flip, then the horizontal flip.
function manipulate(grid, manipulation) {
  for (let r = manipulation & 0x1ff; r > 0; r -= 90) {
    grid = grid[0].map((_, i) => grid.map((row) => row[row.length - 1 - i]))
  }
  if (manipulation & 0x4000) grid = grid.slice().reverse()
  if (manipulation & 0x2000) grid = grid.map((row) => row.slice().reverse())
  return grid
}

test('the reference manipulation rotates counter-clockwise', () => {
  assert.deepEqual(manipulate([[1, 2, 3], [4, 5, 6]], 90), [[3, 6], [2, 5], [1, 4]])
  // FLIP_HORIZONTAL | ROTATE_90 is MIDP TRANS_MIRROR_ROT90 (pixel (x, y) of a W x H image lands at (H-1-y, W-1-x)).
  assert.deepEqual(manipulate([[1, 2, 3], [4, 5, 6]], 0x2000 | 90), [[6, 3], [5, 2], [4, 1]])
})

test('DirectGraphics.drawImage applies every manipulation as the Nokia UI API specifies', async () => {
  const gfx = await loadGfx()
  const colours = [0xff102030, 0xff405060, 0xff708090, 0xffa0b0c0, 0xffd0e0f0, 0xff00ff00]
  const source = gfx.image(3, 2)
  setArgbPixels(source.canvas, colours)
  const grid = [colours.slice(0, 3), colours.slice(3)]
  for (const flips of [0, 0x2000, 0x4000, 0x6000]) {
    for (const rotation of [0, 90, 180, 270]) {
      const manipulation = flips | rotation
      for (const [anchor, x, y] of [[20, 1, 2], [40, 6, 6]]) { // TOP|LEFT, BOTTOM|RIGHT
        const target = gfx.image(7, 7)
        gfx.call('com/nokia/mid/ui/DirectGraphicsImp.drawImage.(Ljavax/microedition/lcdui/Image;IIII)V', target.direct, source.image, x, y, anchor, manipulation)
        const expected = manipulate(grid, manipulation)
        const h = expected.length, w = expected[0].length
        const left = anchor === 20 ? x : x - w, top = anchor === 20 ? y : y - h
        argbPixels(target.canvas).forEach((p, i) => {
          const px = i % 7 - left, py = Math.floor(i / 7) - top
          const want = px >= 0 && py >= 0 && px < w && py < h ? expected[py][px] : WHITE
          assert.equal(p.toString(16), want.toString(16), `manipulation ${manipulation} anchor ${anchor} pixel ${i % 7},${Math.floor(i / 7)}`)
        })
      }
    }
  }
  const target = gfx.image(4, 4)
  assert.throws(() => gfx.call('com/nokia/mid/ui/DirectGraphicsImp.drawImage.(Ljavax/microedition/lcdui/Image;IIII)V', target.direct, source.image, 0, 0, 20, 45), /IllegalArgumentException/)
})

const SHORT_FORMATS = { 4444: 'TYPE_USHORT_4444_ARGB', 444: 'TYPE_USHORT_444_RGB', 565: 'TYPE_USHORT_565_RGB', 555: 'TYPE_USHORT_555_RGB', 1555: 'TYPE_USHORT_1555_ARGB' }

test('DirectGraphics short pixels survive drawPixels then getPixels in every format', async () => {
  const gfx = await loadGfx()
  for (const format of Object.keys(SHORT_FORMATS).map(Number)) {
    const opaque = { 4444: 0xf000, 444: 0, 565: 0, 555: 0, 1555: 0x8000 }[format]
    const used = { 4444: 0xffff, 444: 0x0fff, 565: 0xffff, 555: 0x7fff, 1555: 0xffff }[format]
    const pixels = Int16Array.from({ length: 12 }, (_, i) => ((i * 0x1357 + 0x0abc) & used | opaque) << 16 >> 16)
    const target = gfx.image(5, 4)
    // 4 x 3 pixels from offset 2 with rows 5 apart.
    const src = new Int16Array(2 + 5 * 3)
    pixels.forEach((v, i) => { src[2 + Math.floor(i / 4) * 5 + i % 4] = v })
    gfx.call('com/nokia/mid/ui/DirectGraphicsImp.drawPixels.([SZIIIIIIII)V', target.direct, gfx.array(src), 1, 2, 5, 1, 1, 4, 3, 0, format)
    const back = new Int16Array(12)
    gfx.call('com/nokia/mid/ui/DirectGraphicsImp.getPixels.([SIIIIIII)V', target.direct, gfx.array(back), 0, 4, 1, 1, 4, 3, format)
    assert.deepEqual(Array.from(back, (v) => v & 0xffff), Array.from(pixels, (v) => v & 0xffff), SHORT_FORMATS[format])
  }
})

test('DirectGraphics short pixels expand each channel by bit replication', async () => {
  const gfx = await loadGfx()
  const cases = [
    [4444, 0xf8c3, 0xff88cc33], [444, 0x08c3, 0xff88cc33], [565, 0x8410, 0xff848284],
    [555, 0x4210, 0xff848484], [1555, 0xfc1f, 0xffff00ff],
  ]
  for (const [format, value, argb] of cases) {
    const target = gfx.image(1, 1)
    gfx.call('com/nokia/mid/ui/DirectGraphicsImp.drawPixels.([SZIIIIIIII)V', target.direct, gfx.array(Int16Array.of(value)), 1, 0, 1, 0, 0, 1, 1, 0, format)
    assert.equal(argbPixels(target.canvas)[0].toString(16), argb.toString(16), SHORT_FORMATS[format])
  }
})

test('DirectGraphics transparency: alpha counts only when asked and only for formats that have it', async () => {
  const gfx = await loadGfx()
  const draw = (format, value, transparency) => {
    const target = gfx.image(1, 1)
    gfx.call('com/nokia/mid/ui/DirectGraphicsImp.drawPixels.([SZIIIIIIII)V', target.direct, gfx.array(Int16Array.of(value)), transparency, 0, 1, 0, 0, 1, 1, 0, format)
    return argbPixels(target.canvas)[0]
  }
  assert.equal(draw(4444, 0x0f00, 1), WHITE, '4444 alpha 0 with transparency leaves the target')
  assert.equal(draw(4444, 0x0f00, 0), RED, '4444 without transparency is opaque')
  assert.equal(draw(1555, 0x7c00, 1), WHITE)
  assert.equal(draw(1555, 0x7c00, 0), RED)
  assert.equal(draw(444, 0x0f00, 1), RED, '444 has no alpha')
  const drawInt = (format, value, transparency) => {
    const target = gfx.image(1, 1)
    gfx.call('com/nokia/mid/ui/DirectGraphicsImp.drawPixels.([IZIIIIIIII)V', target.direct, gfx.array(Int32Array.of(value)), transparency, 0, 1, 0, 0, 1, 1, 0, format)
    return argbPixels(target.canvas)[0]
  }
  assert.equal(drawInt(8888, 0x00ff0000, 1), WHITE)
  assert.equal(drawInt(8888, 0x00ff0000, 0), RED)
  assert.equal(drawInt(888, 0x00ff0000, 1), RED, '888 ignores the top byte')
  assert.throws(() => drawInt(4444, 0, 0), /IllegalArgumentException/)
})

test('DirectGraphics int pixels and manipulation of drawPixels', async () => {
  const gfx = await loadGfx()
  const target = gfx.image(3, 2)
  const pixels = Int32Array.of(0xff112233, 0xff445566, 0xff778899, 0xffaabbcc, 0xffddeeff, 0xff010203)
  gfx.call('com/nokia/mid/ui/DirectGraphicsImp.drawPixels.([IZIIIIIIII)V', target.direct, gfx.array(pixels), 0, 0, 2, 0, 0, 2, 3, 0x2000 | 90, 8888)
  const expected = manipulate([[0xff112233, 0xff445566], [0xff778899, 0xffaabbcc], [0xffddeeff, 0xff010203]], 0x2000 | 90).flat()
  assert.deepEqual(argbPixels(target.canvas).map((p) => p.toString(16)), expected.map((p) => p.toString(16)))
  const back = new Int32Array(6)
  gfx.call('com/nokia/mid/ui/DirectGraphicsImp.getPixels.([IIIIIIII)V', target.direct, gfx.array(back), 0, 3, 0, 0, 3, 2, 8888)
  assert.deepEqual(Array.from(back, (p) => (p >>> 0).toString(16)), expected.map((p) => p.toString(16)))
  gfx.call('com/nokia/mid/ui/DirectGraphicsImp.getPixels.([IIIIIIII)V', target.direct, gfx.array(back), 0, 3, 0, 0, 3, 2, 888)
  assert.deepEqual(Array.from(back, (p) => (p >>> 0).toString(16)), expected.map((p) => (p & 0xffffff).toString(16)))
})

test('DirectGraphics.getPixels follows the translation and ignores the clip', async () => {
  const gfx = await loadGfx()
  const target = gfx.image(4, 4)
  setArgbPixels(target.canvas, Array.from({ length: 16 }, (_, i) => 0xff000000 + i))
  gfx.call('javax/microedition/lcdui/Graphics.translate.(II)V', target.graphics, 1, 2)
  gfx.call('javax/microedition/lcdui/Graphics.setClip.(IIII)V', target.graphics, 0, 0, 1, 1)
  const back = new Int32Array(4)
  gfx.call('com/nokia/mid/ui/DirectGraphicsImp.getPixels.([IIIIIIII)V', target.direct, gfx.array(back), 0, 2, 0, 0, 2, 2, 888)
  assert.deepEqual(Array.from(back), [9, 10, 13, 14])
})

test('setARGBColor sets the alpha that getAlphaComponent returns; setColor makes it opaque', async () => {
  const gfx = await loadGfx()
  const { graphics, direct } = gfx.image(2, 2)
  gfx.call('com/nokia/mid/ui/DirectGraphicsImp.setARGBColor.(I)V', direct, 0x80123456 | 0)
  assert.equal(gfx.call('com/nokia/mid/ui/DirectGraphicsImp.getAlphaComponent.()I', direct), 0x80)
  gfx.call('javax/microedition/lcdui/Graphics.setColor.(I)V', graphics, 0x80123456 | 0)
  assert.equal(gfx.call('com/nokia/mid/ui/DirectGraphicsImp.getAlphaComponent.()I', direct), 255)
  gfx.call('com/nokia/mid/ui/DirectGraphicsImp.setARGBColor.(I)V', direct, 0x40808080)
  gfx.call('javax/microedition/lcdui/Graphics.setGrayScale.(I)V', graphics, 0x80)
  assert.equal(gfx.call('com/nokia/mid/ui/DirectGraphicsImp.getAlphaComponent.()I', direct), 255)
})

test('DirectUtils.createImage fills the image with the ARGB colour, alpha included', async () => {
  const gfx = await loadGfx()
  const { image, canvas } = gfx.image(3, 2)
  gfx.call('com/nokia/mid/ui/DirectUtils.setPixels.(Ljavax/microedition/lcdui/Image;I)V', 0, image, 0x80123456 | 0)
  assert.deepEqual(argbPixels(canvas), Array(6).fill(0x80123456))
})

// --- bld/pixels.wasm ---

function referenceABGR(argb, width, height, offset, scanlength, opaque) {
  const out = new Int32Array(width * height)
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      const p = argb[offset + y * scanlength + x] | 0
      out[i] = (p & 0xff00ff00) | (p >>> 16 & 0xff) | (p & 0xff) << 16 | (opaque ? 0xff000000 : 0)
    }
  }
  return out
}

function random(seed) {
  return () => {
    seed = (seed * 1103515245 + 12345) >>> 0
    return seed
  }
}

test('pixels.wasm and the JS loops convert drawRGB pixels identically', async () => {
  const js = await loadGfx({ wasm: false })
  const wasm = await loadGfx({ wasm: true })
  assert.match(js.env.warnings.join(), /pixels.wasm unavailable/)
  assert.deepEqual(wasm.env.warnings, [])
  const next = random(7)
  const special = [0, -1, 0x80000000 | 0, 0x7fffffff, 0x00ff00ff, 0xff00ff00 | 0, 0x01020304]
  const shapes = [[12, 12], [16, 8], [127, 1], [128, 1], [129, 1], [10, 13], [11, 12], [9, 15], [240, 4]]
  for (let n = 0; n < 60; n++) shapes.push([1 + next() % 40, 1 + next() % 40])
  for (const [width, height] of shapes) {
    for (const processAlpha of [0, 1]) {
      const scanlength = width + next() % 4, offset = next() % 5
      const data = Int32Array.from({ length: offset + scanlength * height + 3 }, (_, i) => (i % 11 === 0 ? special[i % special.length] : next() | 0))
      const results = []
      for (const gfx of [js, wasm]) {
        const { graphics } = gfx.image(1, 1)
        gfx.env.puts.length = 0
        gfx.call('javax/microedition/lcdui/Graphics.drawRGB.([IIIIIIIZ)V', graphics, gfx.array(data), offset, scanlength, 0, 0, width, height, processAlpha)
        results.push(gfx.env.puts[0])
      }
      const expected = referenceABGR(data, width, height, offset, scanlength, !processAlpha)
      assert.deepEqual(results[0], expected, `JS ${width}x${height}`)
      assert.deepEqual(results[1], expected, `wasm ${width}x${height}`)
    }
  }
  assert.equal(js.env.wasmCalls, 0)
  const large = shapes.filter(([w, h]) => w * h >= 128).length * 2
  assert.equal(wasm.env.wasmCalls, large, 'wasm converts every call of 128 pixels or more, and only those')
})

test('pixels.wasm grows its memory and keeps negative scanlengths in JS', async () => {
  const wasm = await loadGfx({ wasm: true })
  const { graphics } = wasm.image(1, 1)
  const width = 300, height = 300
  const data = Int32Array.from({ length: width * height }, (_, i) => i * 2654435761)
  wasm.call('javax/microedition/lcdui/Graphics.drawRGB.([IIIIIIIZ)V', graphics, wasm.array(data), 0, width, 0, 0, width, height, 1)
  assert.deepEqual(wasm.env.puts.at(-1), referenceABGR(data, width, height, 0, width, false))
  assert.equal(wasm.env.wasmCalls, 1)
  // Bottom-up rows: offset at the last row, negative scanlength.
  wasm.call('javax/microedition/lcdui/Graphics.drawRGB.([IIIIIIIZ)V', graphics, wasm.array(data), width * (height - 1), -width, 0, 0, width, height, 0)
  assert.deepEqual(wasm.env.puts.at(-1), referenceABGR(data, width, height, width * (height - 1), -width, true))
  assert.equal(wasm.env.wasmCalls, 1)
})

test('pixels.wasm and the JS loops build the same createRGBImage pixels', async () => {
  const next = random(11)
  for (const processAlpha of [0, 1]) {
    const data = Int32Array.from({ length: 20 * 17 }, () => next() | 0)
    const pixels = []
    const loaded = [await loadGfx({ wasm: false }), await loadGfx({ wasm: true })]
    for (const gfx of loaded) {
      const imageData = gfx.alloc({})
      gfx.call('javax/microedition/lcdui/ImageDataFactory.createImmutableImageDecodeRGBImage.(Ljavax/microedition/lcdui/ImageData;[IIIZ)V', 0, imageData, gfx.array(data), 20, 17, processAlpha)
      pixels.push(gfx.env.puts.at(-1))
    }
    assert.deepEqual(pixels[0], referenceABGR(data, 20, 17, 0, 20, !processAlpha))
    assert.deepEqual(pixels[1], pixels[0])
    assert.deepEqual(loaded.map((gfx) => gfx.env.wasmCalls), [0, 1])
  }
})

test('drawString draws each emoji once, also when the anchor needs the text width', async () => {
  // calcStringWidth resets the shared emoji regex while drawString loops on it; this used to loop forever (轩辕剑).
  let drawn = 0
  const emoji = {
    loaded: true,
    regEx: /\ud83d[\ude00-\ude4f]/g,
    squareSize: 16,
    getData() {
      if (++drawn > 100) throw new Error('drawString keeps matching the same emoji')
      return { img: new FakeCanvas({}, 16, 16), x: 0 }
    },
  }
  const gfx = await loadGfx({ emoji, strings: { 1: 'A\ud83d\ude00B\ud83d\ude01C' } })
  const { graphics } = gfx.image(80, 20)
  const HCENTER_TOP = 1 | 16
  gfx.call('javax/microedition/lcdui/Graphics.drawString.(Ljava/lang/String;III)V', graphics, 1, 40, 0, HCENTER_TOP)
  assert.equal(drawn, 2)
})

test('default font sizes: 19px from 320px on the long side, scaled down with a 12px floor below', async () => {
  const SMALL = 8, MEDIUM = 0, LARGE = 16
  const sizes = async (screen) => {
    const gfx = await loadGfx({ screen })
    return [SMALL, MEDIUM, LARGE].map((size) => {
      const addr = gfx.alloc({})
      gfx.call('javax/microedition/lcdui/Font.init.(III)V', addr, 0, 0, size)
      return gfx.nativeOf(addr).fontSize
    })
  }
  assert.deepEqual(await sizes([240, 320]), [15, 19, 23])
  assert.deepEqual(await sizes([320, 240]), [15, 19, 23])
  assert.deepEqual(await sizes([176, 208]), [12, 12, 15])
  assert.deepEqual(await sizes([128, 160]), [12, 12, 15])
})

test('Display.vibrate switches the vibration on until its Java timer switches it off', async () => {
  const { env, call } = await loadGfx()
  const name = 'com/sun/midp/lcdui/DisplayDeviceAccess.vibrate0.(IZ)Z'
  assert.equal(call(name, 0, 1, 1), 1)
  assert.equal(env.vibration.length, 1)
  const [[ms, level]] = env.vibration
  assert.ok(ms >= 10_000, 'long enough for the Java timer to end it')
  assert.equal(level, 1)
  assert.equal(call(name, 0, 1, 0), 1)
  assert.equal(env.vibration[1], 'stop')
})
