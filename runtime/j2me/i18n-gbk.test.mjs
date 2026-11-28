import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

// compat-i18n.js with a stand-in J2ME heap: array "addresses" index into `heap`.
function load() {
  const heap = [null]
  const context = { TextDecoder, Native: {}, J2ME: { getArrayFromAddr: (addr) => heap[addr] } }
  vm.createContext(context)
  vm.runInContext(readFileSync(new URL('compat-i18n.js', import.meta.url), 'utf8'), context, { filename: 'compat-i18n.js' })
  const alloc = (array) => heap.push(array) - 1
  return { I18n: context.CompatI18n, Native: context.Native, alloc }
}

const { I18n, Native, alloc } = load()
const hex = (h) => Uint8Array.from(h.match(/../g), (x) => parseInt(x, 16))
const units = (s) => Uint16Array.from(s, (c) => c.charCodeAt(0))
const toHex = (b) => Buffer.from(b).toString('hex')
function encode(s, four) {
  const u = Uint16Array.from({ length: s.length }, (_, i) => s.charCodeAt(i))
  const out = new Uint8Array(u.length * 4)
  const n = I18n.encode(u, 0, u.length, four, out)
  assert.equal(I18n.encode(u, 0, u.length, four, null), n, 'count matches encode')
  return toHex(out.subarray(0, n))
}

// Expected bytes from Python's gbk / gb18030 codecs.
test('encodes and decodes GBK text', () => {
  assert.equal(encode('你好，世界ABC', false), 'c4e3bac3a3accac0bde7414243')
  assert.equal(encode('é', false), 'a8a6')
  assert.equal(I18n.decode(hex('c4e3bac3a3accac0bde7414243')), '你好，世界ABC')
})

test('GB18030 writes four-byte sequences for characters outside GBK', () => {
  assert.equal(encode('ก😀é', true), '8132ce399439fc36a8a6')
  assert.equal(encode('€', true), 'a2e3')
  assert.equal(I18n.decode(hex('8132ce399439fc36a8a6')), 'ก😀é')
})

test('every GBK two-byte character round-trips', () => {
  const seq = []
  for (let lead = 0x81; lead <= 0xfe; lead++) for (let trail = 0x40; trail <= 0xfe; trail++) if (trail !== 0x7f) seq.push(lead, trail)
  const text = I18n.decode(Uint8Array.from(seq))
  assert.equal(text.length, 23940)
  assert.equal(I18n.decode(hex(encode(text, false))), text)
})

test('every BMP character and a supplementary one round-trip through GB18030', () => {
  let text = ''
  for (let c = 0x80; c < 0x10000; c++) if (c < 0xd800 || c > 0xdfff) text += String.fromCharCode(c)
  text += '😀\u{10FFFF}'
  // GB18030-2022 decoders map the old codes of a few private-use characters to standard ones, so nothing decodes
  // to those characters and they are written as '?'.
  const decoded = I18n.decode(hex(encode(text, true)))
  const lost = text.split('').filter((c, i) => decoded[i] !== c)
  assert.equal(decoded.length, text.length)
  assert.ok(lost.length < 32 && lost.every((c) => c >= '' && c <= '' && encode(c, true) === '3f'), lost.join(','))
})

test('unmappable characters and lone surrogates become "?"', () => {
  assert.equal(encode('aก😀b', false), '613f3f62')
  assert.equal(encode('a\ud83d', true), '613f')
  assert.equal(encode('\ude00b', true), '3f62')
  assert.equal(encode('€', false), '80')
})

test('decodeChunk keeps an incomplete sequence and flushes it at the end', () => {
  const data = hex('41c4e381308130' + '9439fc36' + 'c420' + '42c4')
  const whole = I18n.decode(data)
  assert.equal(whole, 'A你\u0080😀� B�')
  for (let split = 0; split <= data.length; split++) {
    const buf = new Uint8Array(16)
    const chars = new Uint16Array(16)
    let out = ''
    let carry = 0
    for (const [part, eof] of [[data.subarray(0, split), false], [data.subarray(split), true]]) {
      buf.set(part, carry)
      const packed = I18n.decodeChunk(buf, carry + part.length, eof, chars)
      out += String.fromCharCode(...chars.subarray(0, packed >> 2))
      carry = packed & 3
    }
    assert.equal(out, whole, `split at ${split}`)
    assert.equal(carry, 0)
  }
})

test('natives match the native declarations of the Java converters', () => {
  const type = { int: 'I', boolean: 'Z', 'byte[]': '[B', 'char[]': '[C' }
  const dir = new URL('src/i18n/java/com/sun/cldc/i18n/j2me/', import.meta.url)
  const declared = []
  for (const file of readdirSync(dir)) {
    const source = readFileSync(new URL(file, dir), 'utf8')
    for (const [, ret, name, params] of source.matchAll(/static native (\w+) (\w+)\(([^)]*)\)/g)) {
      const sig = params.split(',').map((p) => type[p.trim().split(/\s+/)[0]]).join('')
      declared.push(`com/sun/cldc/i18n/j2me/${file.replace('.java', '')}.${name}.(${sig})${type[ret]}`)
    }
  }
  assert.deepEqual(declared.sort(), Object.keys(Native).sort())
})

test('natives read and write Java arrays', () => {
  const bytes = new Int8Array(8)
  bytes.set([0x41, 0xc4, 0xe3, 0xba].map((b) => (b << 24) >> 24))
  const chars = new Uint16Array(8)
  const packed = Native['com/sun/cldc/i18n/j2me/GBK_Reader.decode.([BIZ[C)I'](0, alloc(bytes), 4, 0, alloc(chars))
  assert.equal(packed >> 2, 2)
  assert.equal(packed & 3, 1)
  assert.equal(String.fromCharCode(...chars.subarray(0, 2)), 'A你')
  assert.equal(bytes[0], (0xba << 24) >> 24)
  assert.equal(Native['com/sun/cldc/i18n/j2me/GBK_Reader.count.([BII)I'](0, alloc(Int8Array.from(hex('c4e3bac3'))), 2, 2), 1)
  const out = new Int8Array(8)
  const n = Native['com/sun/cldc/i18n/j2me/GBK_Writer.encode.([CIIZ[B)I'](0, alloc(units('xก')), 0, 2, 1, alloc(out))
  assert.equal(toHex(new Uint8Array(out.buffer, 0, n)), '788132ce39')
  assert.equal(Native['com/sun/cldc/i18n/j2me/GBK_Writer.encode.([CIIZ[B)I'](0, alloc(units('xก')), 1, 1, 0, 0), 1)
})
