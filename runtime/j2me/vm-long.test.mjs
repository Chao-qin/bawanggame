import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import vm from 'node:vm'

// Java long semantics, computed with BigInt.
const MIN = -(2n ** 63n)
const wrap = (x) => BigInt.asIntN(64, x)
const java = {
  mul: (a, b) => wrap(a * b),
  div: (a, b) => (a === MIN && b === -1n ? MIN : wrap(a / b)), // BigInt division truncates toward zero, like Java
  rem: (a, b) => wrap(a % b), // the sign follows the dividend, like Java
}
const low = (x) => Number(BigInt.asIntN(32, x))
const high = (x) => Number(BigInt.asIntN(32, x >> 32n))
const join = (l, h) => (BigInt(h) << 32n) | BigInt(l >>> 0)

const EDGES = [MIN, MIN + 1n, -1n, 0n, 1n, 2n, -2n, 7n, -7n, 1000n, 2n ** 31n - 1n, -(2n ** 31n), 2n ** 32n, -(2n ** 32n),
  2n ** 32n - 1n, 2n ** 63n - 1n, 0x123456789abcdefn, -0x123456789abcdefn]

// Pairs for every operation: all edge pairs plus random longs, random longs over 32-bit divisors and small divisors.
function pairs() {
  let seed = 0x9e3779b97f4a7c15n
  const next = () => (seed = wrap(seed * 6364136223846793005n + 1442695040888963407n))
  const list = []
  for (const a of EDGES) for (const b of EDGES) list.push([a, b])
  for (let i = 0; i < 3000; i++) {
    const a = next()
    list.push([a, next()], [a, next() >> 32n], [a, (next() & 1023n) - 512n], [a >> 20n, next() >> 50n])
  }
  return list
}
const PAIRS = pairs()

// ops(name) returns (al, ah, bl, bh) => [low, high] of the result.
function check(ops) {
  for (const name of ['mul', 'div', 'rem']) {
    const op = ops(name)
    for (const [a, b] of PAIRS) {
      if (name !== 'mul' && b === 0n) continue // the interpreter and the JIT throw ArithmeticException before calling
      const [l, h] = op(low(a), high(a), low(b), high(b))
      const want = java[name](a, b)
      if (join(l, h) !== want) assert.fail(`${name}(${a}, ${b}) = ${join(l, h)}, want ${want}`)
    }
  }
}

function assembleLongWasm() {
  const require = createRequire(new URL('kernel/package.json', import.meta.url))
  return require('wabt')().then((wabt) => {
    const module = wabt.parseWat('long.wat', readFileSync(new URL('kernel/wasm/long.wat', import.meta.url), 'utf8'))
    try {
      module.validate()
      return new WebAssembly.Instance(new WebAssembly.Module(module.toBinary({}).buffer)).exports
    } finally {
      module.destroy()
    }
  })
}

test('long.wasm multiplies, divides and takes remainders like Java', async () => {
  const wasm = await assembleLongWasm()
  const highWord = new Int32Array(wasm.memory.buffer, 0, 1)
  check((name) => (al, ah, bl, bh) => [wasm[name](al, ah, bl, bh), highWord[0]])
  // The cases i64.div_s would trap on, or Java defines specially.
  const [l, h] = [wasm.div(0, -0x80000000, -1, -1), highWord[0]]
  assert.equal(join(l, h), MIN)
  assert.equal(join(wasm.rem(0, -0x80000000, -1, -1), highWord[0]), 0n)
  assert.equal(join(wasm.rem(-7, -1, 2, 0), highWord[0]), -1n)
  assert.equal(join(wasm.rem(7, 0, -2, -1), highWord[0]), 1n)
})

// bld/j2me.js with bld/native.js: J2ME.lmul/ldiv/lrem, which the JIT's code and the interpreter call.
function loadVm() {
  const context = { config: {}, debugString: 0, console, performance, TextDecoder, TextEncoder }
  context.window = context
  vm.createContext(context)
  for (const file of ['bld/native.js', 'bld/j2me.js']) {
    vm.runInContext(readFileSync(new URL(file, import.meta.url), 'utf8'), context, { filename: file })
  }
  const highWord = vm.runInContext('(function () { return tempReturn0 })', context)
  return { J2ME: context.J2ME, ops: (name) => { const fn = context.J2ME['l' + name]; return (...args) => [fn(...args), highWord()] } }
}

const { J2ME, ops } = loadVm()
const built = typeof J2ME.useWasmLong === 'function' || 'bld/j2me.js predates useWasmLong: run pnpm j2me:build'

test('J2ME.lmul/ldiv/lrem match Java on the asm.js path', () => {
  check(ops)
})

test('J2ME.lmul/ldiv/lrem match Java once long.wasm is installed', { skip: built === true ? false : built }, async () => {
  J2ME.useWasmLong(await assembleLongWasm())
  check(ops)
})
