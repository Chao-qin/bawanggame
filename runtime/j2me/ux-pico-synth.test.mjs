import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

// bld/media.js times MIDI from the synth's song: this is its midiSeconds(), which PicoSynth's song must satisfy.
function midiSeconds(song, tick) {
  let sec = 0, last = 0, perTick = 60 / 120 / (song.timebase / 4)
  for (let i = 0; i < song.ev.length && song.ev[i].t < tick; i++) {
    const e = song.ev[i]
    if (e.m[0] !== 65361) continue
    sec += (e.t - last) * perTick
    last = e.t
    perTick = 60 / e.m[1] / (song.timebase / 4)
  }
  return sec + (tick - last) * perTick
}

// One track, TPQ 96: 2 quarter notes at 120 bpm, then 60 bpm for 2 more.
function smf() {
  const ev = [0, 0xff, 0x51, 3, 0x07, 0xa1, 0x20]
  const note = (n) => ev.push(0, 0x90, n, 100, 0x60, 0x80, n, 0)
  note(60); note(62)
  ev.push(0, 0xff, 0x51, 3, 0x0f, 0x42, 0x40)
  note(64); note(65)
  ev.push(0, 0xff, 0x2f, 0)
  return new Uint8Array([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96, 0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, ev.length, ...ev])
}

function synth() {
  const context = { console, navigator: {} }
  context.window = context
  vm.createContext(context)
  for (const file of ['libs/PicoAudio.min.js', 'libs/picoaudio-synth.js']) {
    vm.runInContext(readFileSync(new URL(file, import.meta.url), 'utf8'), context, { filename: file })
  }
  // Without init(): parsing and timing need no AudioContext.
  const s = Object.create(context.PicoSynth.prototype)
  s.pico = new context.PicoAudio()
  return s
}

test('the song PicoSynth exposes times the track as PicoAudio plays it', () => {
  const s = synth()
  s.loadMIDI(smf().buffer)
  assert.equal(s.song.timebase, 96 * 4)
  assert.deepEqual([...s.song.ev].map((e) => [e.t, ...e.m]), [[0, 65361, 120], [192, 65361, 60]])
  assert.equal(s.maxTick, 384)
  assert.equal(s.playTick, 0)
  assert.equal(s.playing, 0)
  for (const tick of [0, 96, 192, 288, 384]) {
    assert.ok(Math.abs(midiSeconds(s.song, tick) - s.pico.getTime(tick)) < 1e-9, `tick ${tick}`)
  }
  assert.equal(midiSeconds(s.song, s.maxTick), 3) // 1 s at 120 bpm + 2 s at 60 bpm
})

test('short MIDI messages from MIDIControl go to a TinySynth instead of throwing', () => {
  const sent = []
  const context = { console, navigator: {}, sent }
  context.window = context
  vm.createContext(context)
  vm.runInContext('function WebAudioTinySynth() { this.send = function (m) { sent.push(m) } }', context)
  vm.runInContext(readFileSync(new URL('libs/picoaudio-synth.js', import.meta.url), 'utf8'), context)
  const s = Object.create(context.PicoSynth.prototype)
  s.send([0x90, 60, 100])
  s.send([0xb0, 7, 90])
  assert.deepEqual(sent.map((m) => [...m]), [[0x90, 60, 100], [0xb0, 7, 90]])
})
