import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

const read = (name) => readFileSync(new URL(`./${name}`, import.meta.url), 'utf8')

/** keymap.js with the real input engine, a clock the test moves, and a game that may or may not draw frames. */
function createRuntime() {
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
  const context = { window, document: window.document, performance: { now: () => now }, MIDP, config: { gameId: 'g', keys: {} }, vmSetTimeout() {}, TouchLayout: { mapButtons: (buttons) => buttons }, Touchpad: window.Touchpad }
  vm.runInNewContext(read('input-mapping.js'), context)
  vm.runInNewContext(read('keymap.js'), context)
  return {
    edges,
    input: window.__XIAOCHAO_INPUT_CONTROLLER__,
    draw: () => { MIDP.frames += 1 },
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
