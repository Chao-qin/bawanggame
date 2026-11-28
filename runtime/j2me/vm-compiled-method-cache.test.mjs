import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

const SOURCE = readFileSync(new URL('kernel/libs/compiled-method-cache.js', import.meta.url), 'utf8')
const CLASSES_JAR = readFileSync(new URL('java/classes.jar', import.meta.url))
const tick = () => new Promise((resolve) => setImmediate(resolve))

// The part of IndexedDB the cache uses, in memory. Requests complete asynchronously; a transaction completes once
// its requests (including ones issued from their callbacks) are done, or aborts when one failed.
function fakeIndexedDB() {
  const databases = new Map()
  const faults = { putThrows: false, failedPuts: 0 }
  function transaction(data, mode) {
    const tx = { done: false }
    let pending = 0
    let failed = false
    const settle = () => setImmediate(() => {
      if (pending || tx.done) return
      tx.done = true
      if (failed) tx.onabort && tx.onabort()
      else tx.oncomplete && tx.oncomplete()
    })
    const request = (fn) => {
      const r = {}
      pending++
      setImmediate(() => {
        try {
          r.result = fn()
          r.onsuccess && r.onsuccess()
        } catch (e) {
          r.error = e
          failed = true
          r.onerror && r.onerror()
          tx.onerror && tx.onerror()
        }
        pending--
        settle()
      })
      return r
    }
    tx.objectStore = (name) => {
      const store = data.get(name)
      return {
        name,
        get: (key) => request(() => store.rows.get(key)),
        put: (value, key) => {
          assert.equal(mode, 'readwrite')
          if (faults.putThrows) { faults.failedPuts++; throw new DOMException('full', 'QuotaExceededError') }
          return request(() => store.rows.set(key ?? value[store.keyPath], structuredClone(value)))
        },
        clear: () => request(() => store.rows.clear()),
        getAll: (range) => request(() => [...store.rows].filter(([key]) => key >= range.lower && key <= range.upper)
          .map(([, value]) => structuredClone(value))),
      }
    }
    settle()
    return tx
  }
  const indexedDB = {
    open(name) {
      const r = {}
      setImmediate(() => {
        let data = databases.get(name)
        const db = {
          createObjectStore: (store, options) => data.set(store, { keyPath: options && options.keyPath, rows: new Map() }),
          transaction: (_stores, mode) => transaction(data, mode),
        }
        r.result = db
        if (!data) {
          databases.set(name, (data = new Map()))
          r.onupgradeneeded && r.onupgradeneeded()
        }
        r.onsuccess && r.onsuccess()
      })
      return r
    },
  }
  const rows = (store) => databases.get('J2MECompiledMethods')?.get(store)?.rows
  return { indexedDB, faults, rows }
}

// One page load of bld/main-all.js?v=<version>: a fresh CompiledMethodCache sharing `idb`. The cache's own timers
// (flush delay, restore timeout) only run when the test calls runTimers.
function launch(idb, { version = '20261128-1', indexedDB = idb && idb.indexedDB, buildHash } = {}) {
  const timers = []
  const context = {
    document: { currentScript: { src: 'http://127.0.0.1/bld/main-all.js' + (version ? '?v=' + version : '') } },
    indexedDB,
    IDBKeyRange: { bound: (lower, upper) => ({ lower, upper }) },
    URL,
    Map,
    setTimeout: (fn, ms, ...args) => timers.push({ fn, ms, args }),
    J2ME: buildHash ? { buildHash } : undefined,
  }
  vm.createContext(context)
  vm.runInContext(SOURCE, context)
  const cache = context.CompiledMethodCache
  return {
    cache,
    restore: (scope = [cache.jarIdentity(CLASSES_JAR), 'game-a']) => cache.restore(cache.open(), scope),
    runTimers: (ms) => timers.splice(0).forEach((t) => (t.ms <= ms ? t.fn(...t.args) : timers.push(t))),
  }
}

const record = (key) => ({ key, args: ['a'], body: 'return a;', referencedClasses: ['Game'], onStackReplacementEntryPoints: [3] })

async function saveOne(idb, options, key = 'Game.run.()V', scope) {
  const page = launch(idb, options)
  const methods = await page.restore(scope)
  methods.put(record(key))
  page.runTimers(3000)
  for (let i = 0; i < 5; i++) await tick()
}

test('a second launch gets the methods the first one compiled', async () => {
  const idb = fakeIndexedDB()
  const first = await launch(idb).restore()
  assert.equal(first.get('Game.run.()V'), undefined)
  await saveOne(idb)
  const second = await launch(idb).restore()
  const saved = second.get('Game.run.()V')
  assert.deepEqual({ ...saved, id: undefined }, { ...record('Game.run.()V'), id: undefined })
  // Handed out once per launch.
  assert.equal(second.get('Game.run.()V'), undefined)
})

test('another game jar or another classes.jar does not see the methods', async () => {
  const idb = fakeIndexedDB()
  await saveOne(idb)
  assert.equal((await launch(idb).restore(['classes-x', 'game-a'])).get('Game.run.()V'), undefined)
  assert.equal((await launch(idb).restore([launch(idb).cache.jarIdentity(CLASSES_JAR), 'game-b'])).get('Game.run.()V'), undefined)
})

test('a new runtime version clears every saved method', async () => {
  const idb = fakeIndexedDB()
  await saveOne(idb, { version: 'old' })
  await saveOne(idb, { version: 'old' }, 'Other.run.()V', ['classes-x', 'game-b'])
  assert.equal(idb.rows('methods').size, 2)
  const methods = await launch(idb, { version: 'new' }).restore()
  assert.equal(methods.get('Game.run.()V'), undefined)
  assert.equal(idb.rows('methods').size, 0)
  assert.equal(idb.rows('meta').get('version'), 'new')
})

test('without a runtime version nothing is cached', async () => {
  const idb = fakeIndexedDB()
  assert.equal(await launch(idb, { version: '' }).restore(), null)
  assert.equal(idb.rows('methods'), undefined)
})

test('a missing jar identity disables the cache', async () => {
  const idb = fakeIndexedDB()
  assert.equal(await launch(idb).restore([launch(idb).cache.jarIdentity(CLASSES_JAR)]), null)
  assert.equal(await launch(idb).restore([undefined, 'game-a']), null)
})

test('IndexedDB that is missing, throws or fails gives no cache', async () => {
  assert.equal(await launch(null, { indexedDB: undefined }).restore(), null)
  const throwing = { open() { throw new DOMException('denied', 'SecurityError') } }
  assert.equal(await launch(null, { indexedDB: throwing }).restore(), null)
  for (const event of ['onerror', 'onblocked']) {
    const failing = { open() { const r = {}; setImmediate(() => r[event]()); return r } }
    assert.equal(await launch(null, { indexedDB: failing }).restore(), null)
  }
})

test('IndexedDB that never answers gives no cache after the timeout', async () => {
  const page = launch(null, { indexedDB: { open: () => ({}) } })
  let result = 'pending'
  page.restore().then((value) => (result = value))
  await tick()
  assert.equal(result, 'pending')
  page.runTimers(2000)
  await tick()
  assert.equal(result, null)
})

test('a failing write stops saving and keeps the restored methods usable', async () => {
  const idb = fakeIndexedDB()
  await saveOne(idb)
  idb.faults.putThrows = true
  const page = launch(idb)
  const methods = await page.restore()
  methods.put(record('New.run.()V'))
  page.runTimers(3000)
  await tick()
  methods.put(record('Later.run.()V'))
  page.runTimers(3000)
  assert.equal(idb.faults.failedPuts, 1) // saving stopped after the first failure
  assert.ok(methods.get('Game.run.()V'))
  idb.faults.putThrows = false
  assert.equal(idb.rows('methods').size, 1)
})

test('jarIdentity follows the zip central directory', () => {
  const { cache } = launch(null)
  const copy = Buffer.from(CLASSES_JAR)
  assert.equal(cache.jarIdentity(copy), cache.jarIdentity(CLASSES_JAR))
  // A changed CRC-32 in the central directory (offset 16 of its first entry) is another jar.
  const eocd = copy.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  const directory = copy.readUInt32LE(eocd + 16)
  copy[directory + 16] ^= 1
  assert.notEqual(cache.jarIdentity(copy), cache.jarIdentity(CLASSES_JAR))
  // Data that is not a zip is identified by all of its bytes.
  assert.notEqual(cache.jarIdentity(new Uint8Array([1, 2, 3])), cache.jarIdentity(new Uint8Array([1, 2, 4])))
})

test('a rebuilt bld/j2me.js clears the saved methods even with the same runtime version', async () => {
  const idb = fakeIndexedDB()
  await saveOne(idb, { buildHash: 'aaaa' })
  assert.equal((await launch(idb, { buildHash: 'aaaa' }).restore()).get('Game.run.()V') !== undefined, true)
  await saveOne(idb, { buildHash: 'aaaa' })
  assert.equal((await launch(idb, { buildHash: 'bbbb' }).restore()).get('Game.run.()V'), undefined)
})
