import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

// J2ME.compileAndLinkMethod with J2ME.compiledMethodCache (libs/compiled-method-cache.js provides it in the page).
function loadVm() {
  const context = { config: {}, debugString: 0, console, performance, TextDecoder, TextEncoder }
  context.window = context
  vm.createContext(context)
  for (const file of ['bld/native.js', 'bld/j2me.js']) {
    vm.runInContext(readFileSync(new URL(file, import.meta.url), 'utf8'), context, { filename: file })
  }
  return context.J2ME
}

// A class file `Game extends java/lang/Object` whose static (I)V methods have the given bytecode.
function classFile(methods) {
  const pool = []
  const u2 = (value) => [value >> 8 & 0xff, value & 0xff]
  const u4 = (value) => [...u2(value >>> 16), ...u2(value & 0xffff)]
  const utf8 = (text) => { pool.push([1, ...u2(text.length), ...Buffer.from(text)]); return pool.length }
  const classRef = (name) => { const index = utf8(name); pool.push([7, ...u2(index)]); return pool.length }
  const self = classRef('Game')
  const parent = classRef('java/lang/Object')
  const code = utf8('Code')
  const signature = utf8('(I)V')
  const bodies = Object.entries(methods).map(([name, bytes]) => {
    const attribute = [...u2(1), ...u2(1), ...u4(bytes.length), ...bytes, ...u2(0), ...u2(0)]
    return [...u2(0x0009), ...u2(utf8(name)), ...u2(signature), ...u2(1), ...u2(code), ...u4(attribute.length), ...attribute]
  })
  return new Uint8Array([
    0xca, 0xfe, 0xba, 0xbe, ...u2(3), ...u2(45), ...u2(pool.length + 1), ...pool.flat(),
    ...u2(0x0021), ...u2(self), ...u2(parent), ...u2(0), ...u2(0), ...u2(bodies.length), ...bodies.flat(), ...u2(0),
  ])
}

const J2ME = loadVm()
const built = 'compiledMethodCache' in J2ME || 'bld/j2me.js predates compiledMethodCache: run pnpm j2me:build'
const skip = built === true ? false : built

// Each launch loads the game's classes again; class and method ids differ between launches.
function launchGame() {
  // if (n == 0) return; return;
  const game = new J2ME.ClassInfo(classFile({ run: [0x1a, 0x99, 0x00, 0x04, 0xb1, 0xb1], other: [0xb1] }))
  J2ME.CLASSES.classes.Game = game
  return { game, run: game.getLocalMethodByNameString('run', '(I)V') }
}

function cache(records) {
  const saved = []
  return { saved, get: (key) => records[key], put: (record) => saved.push(record) }
}

test('a compiled method is saved with its referenced classes by name', { skip }, () => {
  const { run } = launchGame()
  const methods = cache({})
  J2ME.compiledMethodCache = methods
  const jitCount = J2ME.jitCount || 0
  J2ME.compileAndLinkMethod(run)
  assert.equal(J2ME.jitCount, jitCount + 1)
  assert.equal(methods.saved.length, 1)
  const [record] = methods.saved
  assert.equal(record.key, 'Game.run.(I)V')
  assert.deepEqual([...record.referencedClasses], ['Game'])
  assert.match(record.body, /return;/)
  assert.equal(typeof record.args.join, 'function')
})

test('a saved method is linked without compiling, against this launch\'s classes', { skip }, () => {
  const { game, run } = launchGame()
  // Relocatable source as the JIT writes it: $C<n> is referencedClasses[n], $M<n>_<i> its method i.
  const methods = cache({ 'Game.run.(I)V': { key: 'Game.run.(I)V', args: ['self', 'a'], body: 'return [$C0, $M0_1];', referencedClasses: ['Game'], onStackReplacementEntryPoints: [2] } })
  J2ME.compiledMethodCache = methods
  const jitCount = J2ME.jitCount
  const cached = J2ME.cachedMethodCount
  J2ME.compileAndLinkMethod(run)
  assert.equal(J2ME.jitCount, jitCount)
  assert.equal(J2ME.cachedMethodCount, cached + 1)
  assert.equal(methods.saved.length, 0)
  assert.deepEqual([...run.fn()], [game.id, game.getMethodByIndex(1).id])
  assert.deepEqual([...run.onStackReplacementEntryPoints], [2])
})

test('a saved method that cannot be linked is compiled instead', { skip }, () => {
  const { run } = launchGame()
  const methods = cache({ 'Game.run.(I)V': { key: 'Game.run.(I)V', args: [], body: 'return $C0;', referencedClasses: ['NoSuchClass'], onStackReplacementEntryPoints: [] } })
  J2ME.compiledMethodCache = methods
  const jitCount = J2ME.jitCount
  J2ME.compileAndLinkMethod(run)
  assert.equal(J2ME.jitCount, jitCount + 1)
  assert.equal(methods.saved.length, 1)
  assert.doesNotThrow(() => run.fn(null, 0))
})

test('without a cache methods are compiled as before', { skip }, () => {
  const { run } = launchGame()
  J2ME.compiledMethodCache = null
  const jitCount = J2ME.jitCount
  J2ME.compileAndLinkMethod(run)
  assert.equal(J2ME.jitCount, jitCount + 1)
})
