import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

// Loads kernel/project/vm-timer.js with clocks the test moves by hand.
function load() {
  const real = { wall: 1_795_000_000_000, mono: 1234.5 }
  const context = {
    Date: { now: () => Math.floor(real.wall) }, // like Date.now, whole milliseconds
    performance: { now: () => real.mono },
    setTimeout, clearTimeout, Blob, URL,
  }
  context.window = context
  vm.createContext(context)
  vm.runInContext(readFileSync(new URL('kernel/project/vm-timer.js', import.meta.url), 'utf8'), context)
  const advance = (ms) => { real.wall += ms; real.mono += ms }
  return { clock: context.VMClock, real, advance }
}

test('at 1x the game sees the real clocks unchanged', () => {
  const { clock, real, advance } = load()
  for (const step of [0, 1, 16.7, 999]) {
    advance(step)
    assert.equal(clock.wall(), Math.floor(real.wall))
    assert.equal(clock.mono(), real.mono)
  }
  clock.setSpeed(1)
  clock.setSpeed('1')
  advance(5)
  assert.equal(clock.wall(), Math.floor(real.wall))
  assert.equal(clock.mono(), real.mono)
  assert.equal(clock.delay(37), 37)
})

test('game time runs at the chosen speed from the moment it is chosen', () => {
  const { clock, real, advance } = load()
  const wall0 = real.wall, mono0 = real.mono
  clock.setSpeed(2)
  assert.equal(clock.wall(), wall0)
  advance(1000)
  assert.equal(clock.wall(), wall0 + 2000)
  assert.equal(clock.mono(), mono0 + 2000)
  clock.setSpeed(0.5)
  advance(1000)
  assert.equal(clock.wall(), wall0 + 2500)
  assert.equal(clock.mono(), mono0 + 2500)
})

test('switching speed mid-run keeps both clocks monotonic and continuous', () => {
  const { clock, advance } = load()
  let seed = 7
  const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
  let lastWall = clock.wall(), lastMono = clock.mono(), expected = clock.mono(), speed = 1
  for (let i = 0; i < 2000; i++) {
    if (rand() < 0.2) {
      speed = [0.5, 1, 2, 3, 4][Math.floor(rand() * 5)]
      const before = clock.mono()
      clock.setSpeed(speed)
      assert.equal(clock.mono(), before, 'no jump at a switch')
    }
    const dt = rand() * 40
    advance(dt)
    expected += dt * speed
    const wall = clock.wall(), mono = clock.mono()
    assert.ok(wall >= lastWall, `wall went back at step ${i}`)
    assert.ok(mono >= lastMono, `mono went back at step ${i}`)
    assert.ok(Math.abs(mono - expected) < 1e-6)
    assert.equal(wall, Math.floor(wall))
    lastWall = wall
    lastMono = mono
  }
})

test('timeouts shrink with speed but never become 0 (wait(0) waits forever)', () => {
  const { clock } = load()
  clock.setSpeed(4)
  assert.equal(clock.delay(100), 25)
  assert.equal(clock.delay(1), 1)
  assert.equal(clock.delay(0), 0)
  clock.setSpeed(0.5)
  assert.equal(clock.delay(100), 200)
  clock.setSpeed(0)
  assert.equal(clock.speed(), 1, 'an invalid speed falls back to 1x')
})
