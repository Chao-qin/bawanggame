import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

const read = (name) => readFileSync(new URL(`./${name}`, import.meta.url), 'utf8')

/** keymap.js with the real input engine, a clock the test moves, and a game that may or may not draw frames. */
function createRuntime({ tapFrames = 1 } = {}) {
  let now = 0
  const frames = []
  const edges = []
  const listen = { addEventListener() {}, removeEventListener() {} }
  const window = {
    ...listen, document: { ...listen, hidden: false }, navigator: {}, localStorage: { getItem: () => null, setItem() {} },
    CustomEvent: class {}, dispatchEvent() {}, // No timer of the engine runs: key repeat and gamepads are not under test.
    setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {},
    requestAnimationFrame: (callback) => frames.push(callback),
    Touchpad: { bind: () => ({ destroy() {} }) },
  }
  const MIDP = { frames: 0, sendKeyPress: (code) => edges.push(`P${code}`), sendKeyRelease: (code) => edges.push(`R${code}`), sendKeyRepeat() {} }
  const context = { window, document: window.document, performance: { now: () => now }, MIDP, config: { gameId: 'g', keys: {}, tapFrames }, vmSetTimeout() {}, TouchLayout: { mapButtons: (buttons) => buttons }, Touchpad: window.Touchpad }
  vm.runInNewContext(read('input-mapping.js'), context)
  vm.runInNewContext(read('keymap.js'), context)
  return {
    edges,
    input: window.__XIAOCHAO_INPUT_CONTROLLER__,
    draw: () => { MIDP.frames += 1 },
    // A screen that draws only because a key went down, 10 ms later. How many presses it was told about, and the longest any
    // of them took.
    tap({ taps, every, hold }) {
      const due = []
      let shown = 0
      let repaintAt = 0
      let latest = 0
      const presses = () => edges.filter((edge) => edge[0] === 'P').length
      const before = presses()
      const acts = Array.from({ length: taps }, (_, index) => [[now + index * every, true], [now + index * every + hold, false]]).flat()
      const until = now + taps * every + 2000
      let nextPaint = now
      for (; now < until; now += 1) {
        while (acts.length && now >= acts[0][0]) {
          const down = acts.shift()[1]
          if (down) due.push(now)
          if (down) this.input.press('k', 'num5')
          else this.input.release('k', 'num5')
        }
        if (now >= nextPaint) { nextPaint += 16; frames.splice(0).forEach((callback) => callback(now)) }
        if (presses() - before > shown) {
          latest = Math.max(latest, now - due[shown])
          shown += 1
          repaintAt = now + 10
        }
        if (repaintAt && now >= repaintAt) { repaintAt = 0; MIDP.frames += 1 }
      }
      return { shown, latest }
    },
    // The game draws a frame every `every` ms for `total` ms and sees only what is down when it draws; the player acts at
    // the given times ([ms, action]). How often the game saw the key go down.
    play({ every, total, phase, acts }) {
      const until = now + total
      const from = now
      let nextFrame = now + phase
      let nextPaint = now
      let seen = 0
      let was = false
      const down = () => edges.filter((edge) => edge[0] === 'P').length > edges.filter((edge) => edge[0] === 'R').length
      for (; now < until; now += 1) {
        while (acts.length && now - from >= acts[0][0]) acts.shift()[1]()
        if (now >= nextPaint) { nextPaint += 16; frames.splice(0).forEach((callback) => callback(now)) }
        if (now >= nextFrame) {
          nextFrame += every
          // A game loop reads the keys, then draws.
          if (down() && !was) seen += 1
          was = down()
          MIDP.frames += 1
        }
      }
      return seen
    },
    // The browser keeps painting while the game draws nothing.
    wait: (ms) => { for (let end = now + ms; now < end;) { now += 16; frames.splice(0).forEach((callback) => callback(now)) } },
  }
}

test('a game that draws nothing still gets every press and release of a key', () => {
  const { edges, input, wait } = createRuntime()
  for (let i = 0; i < 2; i += 1) {
    input.press('k', 'num5')
    input.release('k', 'num5')
  }
  assert.deepEqual(edges, ['P53'], 'the first press waits for nothing')
  wait(500)
  assert.deepEqual(edges, ['P53', 'R53', 'P53', 'R53'])
})

test('while the game draws, press and release land in different frames', () => {
  const { edges, input, draw } = createRuntime()
  input.press('k', 'num5')
  input.release('k', 'num5')
  input.press('k', 'num5')
  assert.deepEqual(edges, ['P53'])
  draw()
  assert.deepEqual(edges, ['P53', 'R53'])
  draw()
  assert.deepEqual(edges, ['P53', 'R53', 'P53'])
})

test('no quick tap is lost, whatever the frame rate and wherever in a frame it falls', () => {
  for (const [every, tapFrames, taps, hold, gap] of [[16, 1, 4, 30, 30], [34, 2, 2, 30, 30], [34, 3, 2, 30, 30], [50, 1, 4, 25, 35], [100, 1, 4, 25, 35], [125, 1, 2, 30, 30], [150, 1, 2, 30, 30]]) {
    for (let phase = 0; phase < every; phase += 7) {
      const { input, play } = createRuntime({ tapFrames })
      play({ every, total: every * 12, phase, acts: [] })
      const acts = Array.from({ length: taps }, (_, index) => [
        [index * (hold + gap), () => input.press('k', 'num5')], [index * (hold + gap) + hold, () => input.release('k', 'num5')],
      ]).flat()
      assert.equal(play({ every, total: every * (taps * 2 * tapFrames + 6), phase: 0, acts }), taps, `${every}ms frames, tapFrames ${tapFrames}, phase ${phase}`)
    }
  }
})

test('a screen that draws only when a key goes down gets every press of a quick series, and soon', () => {
  for (const before of [0, 34, 100, 150]) {
    for (const [every, hold] of [[300, 100], [200, 100], [200, 60], [150, 75]]) {
      const runtime = createRuntime()
      if (before) runtime.play({ every: before, total: before * 15, phase: 0, acts: [] })
      const { shown, latest } = runtime.tap({ taps: 20, every, hold })
      assert.equal(shown, 20, `${every} ms apart, held ${hold}, after ${before} ms frames`)
      assert.ok(latest <= 340, `${latest} ms late: ${every} ms apart, held ${hold}, after ${before} ms frames`)
    }
  }
})
