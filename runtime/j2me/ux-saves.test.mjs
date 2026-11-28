import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

// A small in-memory stand-in for kernel/libs/fs.js: the calls saves.js and the game make.
function memoryFs(files) {
  const fds = new Map()
  let nextFd = 3
  const dirname = (p) => p.slice(0, p.lastIndexOf('/')) || '/'
  const fs = {
    normalize: (p) => p.replace(/\/+$/, '') || '/',
    dirname,
    exists: (p) => files.has(p),
    stat: (p) => files.has(p) ? { isDir: !!files.get(p).dir, size: files.get(p).data?.size ?? 0 } : null,
    list: (dir) => [...files.keys()].filter((p) => p !== dir && dirname(p) === dir).map((p) => p.slice(dir.length + (dir === '/' ? 0 : 1)) + (files.get(p).dir ? '/' : '')),
    mkdirp: (p) => { for (let d = p; d !== '/' && !files.has(d); d = dirname(d)) files.set(d, { dir: true }); return true },
    mkdir: (p) => (files.set(p, { dir: true }), true),
    create: (p, blob) => (files.has(p) || !files.has(dirname(p)) ? false : (files.set(p, { data: blob }), true)),
    remove: (p) => ([...fds.values()].includes(p) ? false : files.delete(p)),
    truncate: (p) => files.has(p),
    rename: (a, b) => (files.set(b, files.get(a)), files.delete(a), true),
    getBlob: (p) => files.get(p)?.data ?? null,
    syncStore: () => {},
    open: (p, cb) => { const fd = nextFd++; fds.set(fd, p); cb(fd) },
    write: (fd, bytes) => { files.set(fds.get(fd), { data: new Blob([bytes]) }) },
    ftruncate: () => {},
    close: (fd) => fds.delete(fd),
  }
  return { fs, files }
}

// Runs saves.js as a start of the runtime does, on the given storage (file system, localStorage, slot database).
async function load({ game = 'jar_2Fgame.jar', local = {}, files = new Map([['/', { dir: true }]]), slots = new Map() } = {}) {
  const { fs } = memoryFs(files)
  const localStorage = {
    getItem: (k) => (k in local ? local[k] : null),
    setItem: (k, v) => { local[k] = String(v) },
    removeItem: (k) => { delete local[k] },
  }
  const context = {
    config: { gameId: game, jars: 'jar/game.jar' }, fs, localStorage, loadingPromises: [], initFS: Promise.resolve(),
    LocalJars: { storageId: (jar) => encodeURIComponent(jar).replace(/%/g, '_') },
    MIDP: { fsRoots: ['MemoryCard/', 'Persistent/', 'Phone/', 'Private/'] },
    tr: (ru, en, zh) => zh ?? en, Blob, atob, btoa, console, Date,
  }
  context.window = context
  vm.createContext(context)
  vm.runInContext(readFileSync(new URL('saves.js', import.meta.url), 'utf8'), context)
  const Saves = context.Saves
  Object.assign(Saves.store, {
    list: async () => [...slots.values()].filter((s) => s.game === game),
    get: async (k) => slots.get(k),
    put: async (s) => { slots.set(s.key, s) },
    remove: async (k) => { slots.delete(k) },
  })
  await Promise.all(context.loadingPromises)
  const put = (path, text) => { fs.mkdirp(fs.dirname(path)); files.delete(path); fs.create(path, new Blob([text])) }
  const read = async (path) => files.has(path) ? files.get(path).data.text() : null
  return { Saves, fs, files, slots, local, put, read, context }
}

const RMS = '/RecordStore/jar_2Fgame.jar'

test('tracks the memory-card files the game writes, not record stores or other paths', async () => {
  const { Saves, fs, put, local } = await load()
  put(RMS + '/save.0', 'r')
  put('/MemoryCard/g/a.dat', 'a')
  fs.mkdirp('/Phone')
  fs.open('/Phone/b.dat', (fd) => fs.write(fd, new Uint8Array([1])))
  put('/MemoryCard/g/c.tmp', 'c')
  fs.rename('/MemoryCard/g/c.tmp', '/MemoryCard/g/c.dat')
  put('/elsewhere/x', 'x')
  assert.deepEqual(JSON.parse(local['j2me.saves.card.jar_2Fgame.jar']), ['/MemoryCard/g/a.dat', '/Phone/b.dat', '/MemoryCard/g/c.tmp', '/MemoryCard/g/c.dat'])
  const slot = Saves.snapshot('s', false)
  assert.deepEqual([...slot.files].map((f) => f.path).sort(), ['/MemoryCard/g/a.dat', '/MemoryCard/g/c.dat', '/Phone/b.dat', '@rms/save.0'])
})

test('a staged restore is applied at the next start after an automatic backup', async () => {
  const local = {}
  let t = await load({ local })
  t.put(RMS + '/save.0', 'level 3')
  t.put(RMS + '/extra.0', 'old')
  t.put('/MemoryCard/g/a.dat', 'card 3')
  await t.Saves.save('A')
  t.put(RMS + '/save.0', 'level 9')
  t.put(RMS + '/new.0', 'created after A')
  t.put('/MemoryCard/g/a.dat', 'card 9')
  t.files.delete(RMS + '/extra.0')
  t.Saves.restore('jar_2Fgame.jar\nA')
  assert.equal(await t.read(RMS + '/save.0'), 'level 9', 'nothing changes before the restart')

  // Restart on the same storage: the restore runs before the game would.
  t = await load({ local, files: t.files, slots: t.slots })
  assert.equal(await t.read(RMS + '/save.0'), 'level 3')
  assert.equal(await t.read(RMS + '/extra.0'), 'old')
  assert.equal(await t.read(RMS + '/new.0'), null)
  assert.equal(await t.read('/MemoryCard/g/a.dat'), 'card 3')
  assert.equal(t.Saves.pending(), null)
  const auto = [...t.slots.values()].filter((s) => s.auto)
  assert.equal(auto.length, 1)
  assert.deepEqual(await Promise.all(auto[0].files.map(async (f) => f.path + '=' + await f.data.text())).then((a) => a.sort()),
    ['/MemoryCard/g/a.dat=card 9', '@rms/new.0=created after A', '@rms/save.0=level 9'])
})

test('keeps only the three newest automatic backups', async () => {
  const t = await load()
  t.put(RMS + '/save.0', 'x')
  await t.Saves.save('A')
  for (let i = 0; i < 5; i++) {
    t.Saves.restore('jar_2Fgame.jar\nA')
    t.context.Date = class extends Date { static now() { return 1_800_000_000_000 + i * 1000 } }
    await t.Saves.applyPending()
  }
  const slots = [...t.slots.values()]
  assert.equal(slots.filter((s) => s.auto).length, 3)
  assert.ok(slots.some((s) => s.name === 'A' && !s.auto))
})

test('export and import round-trip the bytes and reject other files', async () => {
  const t = await load()
  t.put(RMS + '/save.0', '\u0000ÿbinary')
  await t.Saves.save('A')
  const text = await t.Saves.exportText('jar_2Fgame.jar\nA')
  const name = await t.Saves.importText(text, ['A'])
  assert.equal(name, 'A · 导入')
  const imported = t.slots.get('jar_2Fgame.jar\n' + name)
  assert.deepEqual([...new Uint8Array(await imported.files[0].data.arrayBuffer())], [...new Uint8Array(await t.files.get(RMS + '/save.0').data.arrayBuffer())])
  assert.throws(() => t.Saves.importText('{"x":1}', []), /不是存档文件/)
  const other = await load({ game: 'jar_2Fother.jar' })
  assert.throws(() => other.Saves.importText(text, []), /另一个游戏/)
})

test('a restored slot writes only this game\'s record stores and memory-card paths', async () => {
  const local = {}
  let t = await load({ local })
  t.put('/RecordStore/jar_2Fother.jar/save.0', 'other game')
  t.slots.set('jar_2Fgame.jar\nX', {
    key: 'jar_2Fgame.jar\nX', game: 'jar_2Fgame.jar', name: 'X', at: 1, auto: false,
    files: [
      { path: '@rms/save.0', data: new Blob(['mine']) },
      { path: '@rms/../jar_2Fother.jar/save.0', data: new Blob(['overwritten']) },
      { path: '/RecordStore/jar_2Fother.jar/save.0', data: new Blob(['overwritten']) },
      { path: '/elsewhere/x', data: new Blob(['x']) },
      { path: '/MemoryCard/g/a.dat', data: new Blob(['card']) },
    ],
  })
  t.Saves.restore('jar_2Fgame.jar\nX')
  t = await load({ local, files: t.files, slots: t.slots })
  assert.equal(await t.read(RMS + '/save.0'), 'mine')
  assert.equal(await t.read('/MemoryCard/g/a.dat'), 'card')
  assert.equal(await t.read('/RecordStore/jar_2Fother.jar/save.0'), 'other game')
  assert.equal(await t.read('/elsewhere/x'), null)
})

test('a restore keeps card files the game did not create and drops the ones it created after the slot', async () => {
  const local = {}
  const files = new Map([['/', { dir: true }], ['/MemoryCard', { dir: true }], ['/MemoryCard/g', { dir: true }],
    ['/MemoryCard/g/old.sav', { data: new Blob(['from before tracking']) }]])
  let t = await load({ local, files })
  t.put(RMS + '/save.0', 'r')
  await t.Saves.save('A')
  // After the slot: the game rewrites the old save, creates a new file, and the user uploads one in the file manager.
  t.fs.open('/MemoryCard/g/old.sav', (fd) => { t.fs.write(fd, new Uint8Array([33])); t.fs.close(fd) })
  t.put('/MemoryCard/g/new.sav', 'created after A')
  t.Saves.untracked(() => t.fs.create('/MemoryCard/upload.bin', new Blob(['user file'])))
  t.Saves.restore('jar_2Fgame.jar\nA')
  t = await load({ local, files: t.files, slots: t.slots })
  assert.notEqual(await t.read('/MemoryCard/g/old.sav'), null)
  assert.equal(await t.read('/MemoryCard/upload.bin'), 'user file')
  assert.equal(await t.read('/MemoryCard/g/new.sav'), null)
})

test('a card file the game opened is part of the next slot', async () => {
  const files = new Map([['/', { dir: true }], ['/MemoryCard', { dir: true }], ['/MemoryCard/g.sav', { data: new Blob(['old']) }]])
  const t = await load({ files })
  t.fs.open('/MemoryCard/g.sav', (fd) => t.fs.close(fd))
  assert.deepEqual([...t.Saves.snapshot('s', false).files].map((f) => f.path), ['/MemoryCard/g.sav'])
})

test('saving under a taken name adds a number instead of replacing the slot', async () => {
  const t = await load()
  t.put(RMS + '/save.0', 'x')
  assert.equal(await t.Saves.save('A'), 'A')
  assert.equal(await t.Saves.save('A'), 'A (2)')
  assert.deepEqual([...t.slots.values()].map((s) => s.name).sort(), ['A', 'A (2)'])
})

test('a card save the game rewrites by delete and create is not treated as created by the game', async () => {
  const local = {}
  const files = new Map([['/', { dir: true }], ['/MemoryCard', { dir: true }], ['/MemoryCard/g.sav', { data: new Blob(['before']) }]])
  let t = await load({ local, files })
  t.put(RMS + '/save.0', 'r')
  await t.Saves.save('early')
  t.fs.remove('/MemoryCard/g.sav')
  t.fs.create('/MemoryCard/g.sav', new Blob(['after']))
  t.Saves.restore('jar_2Fgame.jar\nearly')
  t = await load({ local, files: t.files, slots: t.slots })
  assert.equal(await t.read('/MemoryCard/g.sav'), 'after')
})

test('card files a restore writes are not counted as created by the game', async () => {
  const local = {}
  const files = new Map([['/', { dir: true }], ['/MemoryCard', { dir: true }], ['/MemoryCard/u.sav', { data: new Blob(['uploaded']) }]])
  let t = await load({ local, files })
  t.put(RMS + '/save.0', 'r')
  await t.Saves.save('S0')
  t.fs.open('/MemoryCard/u.sav', (fd) => t.fs.close(fd))
  await t.Saves.save('S1')
  t.Saves.restore('jar_2Fgame.jar\nS1')
  t = await load({ local, files: t.files, slots: t.slots })
  assert.equal(local['j2me.saves.made.jar_2Fgame.jar'], undefined)
  t.Saves.restore('jar_2Fgame.jar\nS0')
  t = await load({ local, files: t.files, slots: t.slots })
  assert.equal(await t.read('/MemoryCard/u.sav'), 'uploaded')
})

test('undoing a restore with its automatic backup removes card files the restore brought in', async () => {
  const local = {}
  let t = await load({ local })
  t.put(RMS + '/save.0', 'r')
  t.slots.set('jar_2Fgame.jar\nI', { key: 'jar_2Fgame.jar\nI', game: 'jar_2Fgame.jar', name: 'I', at: 1, auto: false,
    files: [{ path: '@rms/save.0', data: new Blob(['imported']) }, { path: '/MemoryCard/x.sav', data: new Blob(['x']) }] })
  t.Saves.restore('jar_2Fgame.jar\nI')
  t = await load({ local, files: t.files, slots: t.slots })
  assert.equal(await t.read('/MemoryCard/x.sav'), 'x')
  const auto = [...t.slots.values()].find((s) => s.auto)
  t.Saves.restore(auto.key)
  t = await load({ local, files: t.files, slots: t.slots })
  assert.equal(await t.read('/MemoryCard/x.sav'), null)
  assert.equal(await t.read(RMS + '/save.0'), 'r')
})

test('a renamed card file is created by the game only when the old name was', async () => {
  const local = {}
  const files = new Map([['/', { dir: true }], ['/MemoryCard', { dir: true }], ['/MemoryCard/user.dat', { data: new Blob(['user']) }]])
  let t = await load({ local, files })
  t.put(RMS + '/save.0', 'r')
  await t.Saves.save('early')
  t.fs.rename('/MemoryCard/user.dat', '/MemoryCard/renamed.dat')
  t.put('/MemoryCard/tmp.dat', 'game')
  t.fs.rename('/MemoryCard/tmp.dat', '/MemoryCard/game.dat')
  t.Saves.restore('jar_2Fgame.jar\nearly')
  t = await load({ local, files: t.files, slots: t.slots })
  assert.equal(await t.read('/MemoryCard/renamed.dat'), 'user')
  assert.equal(await t.read('/MemoryCard/game.dat'), null)
})
