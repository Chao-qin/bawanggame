import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

const source = readFileSync(new URL('./compat-vendor.js', import.meta.url), 'utf8')

function load() {
  const context = { console, Math, Uint8Array, Error, RangeError }
  vm.runInNewContext(source, context)
  return context.VendorCompat
}

// Writes an OTT ringtone bit by bit, following the Smart Messaging layout.
class BitWriter {
  constructor() { this.bits = [] }
  put(value, n) { for (let i = n - 1; i >= 0; i--) this.bits.push(value >> i & 1) }
  align() { while (this.bits.length % 8) this.bits.push(0) }
  bytes() {
    const out = new Uint8Array(Math.ceil(this.bits.length / 8))
    this.bits.forEach((b, i) => { out[i >> 3] |= b << 7 - (i & 7) })
    return out
  }
}

function ott({ title = 'test', patterns }) {
  const w = new BitWriter()
  w.put(2, 8) // two commands
  w.put(0x25, 7); w.align() // <ringing-tone-programming>
  w.put(0x1d, 7) // <sound>
  w.put(1, 3) // basic song
  w.put(title.length, 4)
  for (const ch of title) w.put(ch.charCodeAt(0), 8)
  w.put(patterns.length, 8)
  for (const p of patterns) {
    w.put(0, 3); w.put(p.id, 2); w.put(p.loop || 0, 4); w.put(p.body.length, 8)
    for (const ins of p.body) {
      const [op, ...args] = ins
      if (op === 'note') { w.put(1, 3); w.put(args[0], 4); w.put(args[1], 3); w.put(args[2] || 0, 2) }
      if (op === 'scale') { w.put(2, 3); w.put(args[0], 2) }
      if (op === 'style') { w.put(3, 3); w.put(args[0], 2) }
      if (op === 'tempo') { w.put(4, 3); w.put(args[0], 5) }
      if (op === 'volume') { w.put(5, 3); w.put(args[0], 4) }
    }
  }
  w.put(0, 8) // <command-end>
  return w.bytes()
}

// Minimal SMF reader: returns tempo (us/quarter) and absolute-tick note on/off events of track 1.
function readMidi(bytes) {
  const b = Array.from(bytes)
  assert.equal(String.fromCharCode(...b.slice(0, 4)), 'MThd')
  const ppq = b[12] << 8 | b[13]
  assert.equal(String.fromCharCode(...b.slice(14, 18)), 'MTrk')
  const len = b[18] << 24 | b[19] << 16 | b[20] << 8 | b[21]
  assert.equal(len, b.length - 22)
  let i = 22, tick = 0
  const events = []
  const varLen = () => { let v = 0, c; do { c = b[i++]; v = v << 7 | c & 0x7f } while (c & 0x80); return v }
  while (i < b.length) {
    tick += varLen()
    const s = b[i++]
    if (s === 0xff) {
      const type = b[i++], n = varLen()
      if (type === 0x51) events.push({ tick, tempo: b[i] << 16 | b[i + 1] << 8 | b[i + 2] })
      if (type === 0x2f) events.push({ tick, end: true })
      i += n
    } else if ((s & 0xf0) === 0xb0) {
      events.push({ tick, cc: b[i++], value: b[i++] })
    } else if ((s & 0xf0) === 0xc0) {
      events.push({ tick, program: b[i++] })
    } else {
      events.push({ tick, on: (s & 0xf0) === 0x90, note: b[i++], velocity: b[i++] })
    }
  }
  return { ppq, events }
}

test('the OTT encoder used here produces the header of the widely published "test" ringtone (02 4A 3A 51 D1 95 CD D0 ...)', () => {
  const bytes = ott({ patterns: [] })
  assert.deepEqual(Array.from(bytes.slice(0, 8)), [0x02, 0x4a, 0x3a, 0x51, 0xd1, 0x95, 0xcd, 0xd0])
})

test('OTT notes become MIDI notes with spec defaults (scale-2, 63 bpm, natural style)', () => {
  const { ottToMidi } = load()
  // A (note 10) quarter, rest eighth, C (1) dotted half
  const midi = readMidi(ottToMidi(ott({ patterns: [{ id: 0, body: [['note', 10, 2], ['note', 0, 3], ['note', 1, 1, 1]] }] })))
  assert.equal(midi.ppq, 96)
  const [program, tempo, ...rest] = midi.events
  assert.deepEqual(tempo, { tick: 0, tempo: Math.floor(60e6 / 63) })
  assert.equal(program.program, 80)
  const ons = rest.filter((e) => e.on)
  assert.deepEqual(ons.map((e) => [e.tick, e.note]), [[0, 81], [96 + 48, 72]]) // A5 = 880 Hz, then C5
  const offs = rest.filter((e) => e.on === false)
  assert.deepEqual(offs.map((e) => e.tick), [96 - 6, 144 + 288 - 18]) // natural style leaves a 1/16 gap
  assert.equal(rest.at(-1).end, true)
  assert.equal(rest.at(-1).tick, 144 + 288)
  assert.deepEqual({ ...rest.at(-2) }, { tick: 144 + 288, cc: 123, value: 0 }) // last event marks the true end
})

test('OTT scale, style, tempo, volume and pattern loops', () => {
  const { ottToMidi } = load()
  const midi = readMidi(ottToMidi(ott({
    patterns: [
      { id: 0, loop: 1, body: [['scale', 0], ['style', 2], ['tempo', 19], ['volume', 7], ['note', 12, 3]] },
      { id: 1, body: [['style', 1], ['note', 2, 4, 3], ['volume', 0], ['note', 5, 2]] },
    ],
  })))
  const tempos = midi.events.filter((e) => e.tempo)
  assert.deepEqual(tempos.map((e) => [e.tick, e.tempo]), [[0, Math.floor(60e6 / 63)], [0, Math.floor(60e6 / 225)], [48, Math.floor(60e6 / 225)]])
  const ons = midi.events.filter((e) => e.on)
  // B4 eighth twice (pattern played loop + 1 times), then C#5 1/16 triplet; volume 0 is a rest
  assert.deepEqual(ons.map((e) => [e.tick, e.note, e.velocity]), [[0, 71, 59], [48, 71, 59], [96, 61, 59]])
  const offs = midi.events.filter((e) => e.on === false)
  assert.deepEqual(offs.map((e) => e.tick), [24, 72, 96 + 16]) // staccato halves, continuous is full length
  assert.equal(midi.events.at(-1).tick, 96 + 16 + 96)
})

test('a published OTT sample decodes to a 160 bpm melody', () => {
  const { ottToMidi } = load()
  const hex = '024A3A51D195CDD004001B20550590610560558550548540820849900000'
  const midi = readMidi(ottToMidi(Uint8Array.from(hex.match(/../g), (h) => parseInt(h, 16))))
  assert.equal(midi.events.filter((e) => e.tempo).at(-1).tempo, Math.floor(60e6 / 160))
  assert.deepEqual(midi.events.filter((e) => e.on).map((e) => e.note), [76, 77, 79, 76, 76, 76, 76, 76, 80])
})

test('OTT pattern with zero instructions replays an earlier pattern of the same id', () => {
  const { ottToMidi } = load()
  const midi = readMidi(ottToMidi(ott({ patterns: [{ id: 2, body: [['note', 3, 2]] }, { id: 2, body: [] }] })))
  assert.deepEqual(midi.events.filter((e) => e.on).map((e) => e.tick), [0, 96])
})

test('broken OTT data is rejected', () => {
  const { ottToMidi } = load()
  assert.throws(() => ottToMidi(new Uint8Array([0x02, 0x4a])), /truncated/)
  assert.throws(() => ottToMidi(new Uint8Array([0x01, 0x00, 0, 0])), /no <sound>/)
})

test('tones map to the nearest MIDI note and last the given milliseconds', () => {
  const { toneToMidi } = load()
  const midi = readMidi(toneToMidi(440, 250))
  assert.equal(midi.events[1].tempo, 96000) // 1 tick = 1 ms at 96 ppq
  const ons = midi.events.filter((e) => e.on)
  assert.deepEqual(ons.map((e) => e.note), [69])
  assert.equal(midi.events.filter((e) => e.on === false)[0].tick, 250)
  assert.deepEqual(readMidi(toneToMidi(3951, 10)).events.filter((e) => e.on).map((e) => e.note), [107])
  const silent = readMidi(toneToMidi(0, 300))
  assert.equal(silent.events.filter((e) => e.on).length, 0)
  assert.equal(silent.events.at(-1).tick, 300)
})

test('MIDI and WAV headers are recognised', () => {
  const { isMidi, isWav } = load()
  const enc = (s) => new Uint8Array([...s].map((c) => c.charCodeAt(0)))
  assert.equal(isMidi(enc('MThd\0\0\0\x06')), true)
  assert.equal(isMidi(enc('RIFF')), false)
  assert.equal(isWav(enc('RIFF\0\0\0\0WAVEfmt ')), true)
  assert.equal(isWav(enc('RIFF\0\0\0\0AVI ')), false)
})
