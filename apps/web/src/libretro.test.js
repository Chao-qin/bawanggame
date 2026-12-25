import assert from 'node:assert/strict'
import test from 'node:test'
import { isPageReload, libretroFile, libretroRunnerUrl, libretroSramKey, libretroStateKey, readLibretroMessage } from './libretro.js'

test('libretro runner URLs stay inside the catalogue', () => {
  assert.equal(libretroFile('input-save-demo.nes'), 'input-save-demo.nes')
  assert.equal(libretroFile('../secret.nes'), null)
  assert.equal(libretroFile('demo.txt'), null)
  assert.equal(libretroRunnerUrl('input-save-demo.nes'), '/libretro-runner.html?game=input-save-demo.nes')
  assert.equal(libretroRunnerUrl('my demo.nes'), null)
  assert.equal(libretroRunnerUrl('input-save-demo.nes', { sync: true }), '/libretro-runner.html?game=input-save-demo.nes&sync=1')
})

test('libretro saves are per ROM and messages are bounded to three types', () => {
  assert.equal(libretroSramKey('a.nes'), 'xiaochao.libretro.sram.a.nes')
  assert.equal(libretroStateKey('a.nes'), 'xiaochao.libretro.state.a.nes')
  assert.deepEqual(readLibretroMessage({ source: 'xiaochao-libretro', type: 'ready' }), { type: 'ready', payload: undefined })
  assert.deepEqual(readLibretroMessage({ source: 'xiaochao-libretro', type: 'sram', payload: 'AA==' }), { type: 'sram', payload: 'AA==' })
  assert.equal(readLibretroMessage({ source: 'other', type: 'sram' }), null)
  assert.equal(readLibretroMessage({ source: 'xiaochao-libretro', type: 'eval' }), null)
  assert.deepEqual(readLibretroMessage({ source: 'xiaochao-libretro', type: 'sync', payload: { kind: 'stepped' } }), { type: 'sync', payload: { kind: 'stepped' } })
})

test('a hard page reload is recognized so a refreshed game starts fresh from its battery save', () => {
  assert.equal(isPageReload({ performance: { getEntriesByType: () => [{ type: 'reload' }] } }), true)
  assert.equal(isPageReload({ performance: { getEntriesByType: () => [{ type: 'navigate' }] } }), false)
  assert.equal(isPageReload({}), false)
  assert.equal(isPageReload({ performance: { getEntriesByType: () => { throw new Error('blocked') } } }), false)
})
test('libretro battery saves list, export and import through the save centre', async () => {
  const { exportLibretroSave, importLibretroSave, listLibretroSaves, removeLibretroSave } = await import('./runtime/libretro-saves.js')
  const values = new Map()
  const storage = {
    get length() { return values.size },
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  }
  storage.setItem('xiaochao.libretro.sram.demo.nes', 'AQAAAA==')
  storage.setItem('xiaochao.libretro.at.demo.nes', '1700000000000')
  const rows = listLibretroSaves(storage)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].file, 'demo.nes')
  assert.equal(rows[0].at, 1700000000000)

  const pack = exportLibretroSave('xiaochao.libretro.sram.demo.nes', storage)
  assert.equal(pack.platform, 'libretro')
  assert.equal(pack.files[0].path, 'save.srm')

  removeLibretroSave('xiaochao.libretro.sram.demo.nes', storage)
  assert.equal(listLibretroSaves(storage).length, 0)
  importLibretroSave(pack, { storage })
  assert.equal(storage.getItem('xiaochao.libretro.sram.demo.nes'), 'AQAAAA==')
  assert.ok(Number(storage.getItem('xiaochao.libretro.at.sram.demo.nes')) > 0)
})


test('libretro state can be exported, removed and restored independently', async () => {
  const { listLibretroSaves, exportLibretroSave, removeLibretroSave, importLibretroSave } = await import('./runtime/libretro-saves.js')
  const values = new Map()
  const storage = { get length() { return values.size }, key: i => [...values.keys()][i] ?? null,
    getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, String(v)), removeItem: k => values.delete(k) }
  storage.setItem('xiaochao.libretro.state.a.gb', 'AQ==')
  const [row] = listLibretroSaves(storage)
  assert.equal(row.name, '即时存档')
  const pack = exportLibretroSave(row.key, storage)
  assert.equal(pack.files[0].path, 'state.bin')
  removeLibretroSave(row.key, storage)
  importLibretroSave(pack, { storage })
  assert.equal(storage.getItem(row.key), 'AQ==')
})


test('importing a battery save preserves state and timestamps are independent', async () => {
  const { importLibretroSave, listLibretroSaves } = await import('./runtime/libretro-saves.js')
  const values = new Map([['xiaochao.libretro.state.a.gb', 'AQ=='], ['xiaochao.libretro.at.state.a.gb', '10']])
  const storage = { get length() { return values.size }, key: i => [...values.keys()][i] ?? null, getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, String(v)), removeItem: k => values.delete(k) }
  importLibretroSave({ gameKey: 'a.gb', files: [{ path: 'save.srm', data: 'Ag==' }] }, { storage })
  assert.equal(storage.getItem('xiaochao.libretro.state.a.gb'), 'AQ==')
  assert.equal(storage.getItem('xiaochao.libretro.at.prefer-sram.a.gb'), '1')
  const rows = listLibretroSaves(storage)
  assert.equal(rows.find(row => row.name === '即时存档').at, 10)
  assert.ok(rows.find(row => row.name === '电池存档').at > 10)
})

test('runner archives an old state after battery import before resuming automatic states', async () => {
  const { readFileSync } = await import('node:fs')
  const { runInNewContext } = await import('node:vm')
  const { listLibretroSaves, exportLibretroSave, removeLibretroSave, importLibretroSave } = await import('./runtime/libretro-saves.js')
  const values = new Map([['xiaochao.libretro.state.a.nes', 'T0xE'], ['xiaochao.libretro.at.state.a.nes', '123'], ['xiaochao.libretro.at.prefer-sram.a.nes', '1']])
  const storage = { get length() { return values.size }, key: i => [...values.keys()][i] ?? null, getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, String(v)), removeItem: k => values.delete(k) }
  const events = {}, timers = []
  const parent = { postMessage() {} }
  const window = { parent, addEventListener: (name, cb) => { events[name] = cb }, setTimeout() {}, EJS_emulator: { gameManager: { getState: () => Uint8Array.from([1, 2]) } } }
  const html = readFileSync(new URL('../../../runtime/libretro/libretro-runner.html', import.meta.url), 'utf8')
  runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], { window, localStorage: storage, location: { search: '?game=a.nes' }, URLSearchParams, Uint8Array, Date, JSON, console, btoa: s => Buffer.from(s, 'binary').toString('base64'), atob: s => Buffer.from(s, 'base64').toString('binary'), setInterval: fn => { timers.push(fn); return timers.length } })
  window.EJS_onGameStart()
  timers[1]()
  assert.equal(storage.getItem('xiaochao.libretro.state.a.nes'), 'T0xE')
  events.message({ source: parent, data: { source: 'xiaochao-app', type: 'save-data', payload: {} } })
  timers[1]()
  assert.equal(storage.getItem('xiaochao.libretro.state.a.nes'), 'AQI=')
  assert.equal(storage.getItem('xiaochao.libretro.at.prefer-sram.a.nes'), null)
  const backup = listLibretroSaves(storage).find(row => row.name === '即时存档备份')
  assert.equal(backup.value, 'T0xE')
  assert.equal(backup.at, 123)
  const pack = exportLibretroSave(backup.key, storage)
  assert.equal(pack.files[0].path, 'state.bin')
  removeLibretroSave(backup.key, storage)
  importLibretroSave(pack, { storage })
  assert.equal(storage.getItem('xiaochao.libretro.state.a.nes'), 'T0xE')
})

test('runner uses the key parameter and blob ROM source for a local cartridge', async () => {
  const { readFileSync } = await import('node:fs')
  const { runInNewContext } = await import('node:vm')
  const values = new Map()
  const storage = { get length() { return values.size }, key: i => [...values.keys()][i] ?? null, getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, String(v)), removeItem: k => values.delete(k) }
  const events = {}, timers = []
  const parent = { postMessage() {} }
  const window = {
    parent,
    addEventListener: (name, cb) => { events[name] = cb },
    setTimeout() {},
    EJS_emulator: { gameManager: { saveSaveFiles() {}, getSaveFile: () => Uint8Array.from([1, 2]), getState: () => Uint8Array.from([3]) } },
  }
  const html = readFileSync(new URL('../../../runtime/libretro/libretro-runner.html', import.meta.url), 'utf8')
  runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], {
    window, localStorage: storage, location: { search: '?game=record-1&rom=blob%3Ahttp%3A%2F%2Flocalhost%2From&key=local%3Arecord-1&system=gb' },
    URLSearchParams, Uint8Array, Date, JSON, console, btoa: s => Buffer.from(s, 'binary').toString('base64'), atob: s => Buffer.from(s, 'base64').toString('binary'),
    setInterval: fn => { timers.push(fn); return timers.length },
  })
  assert.equal(window.EJS_core, 'mgba')
  assert.equal(window.EJS_gameUrl, 'blob:http://localhost/rom')
  window.EJS_onGameStart()
  events.message({ source: parent, data: { source: 'xiaochao-app', type: 'save-data', payload: {} } })
  timers[0]()
  assert.equal(storage.getItem('xiaochao.libretro.sram.local:record-1'), 'AQI=')
  assert.equal(storage.getItem('xiaochao.libretro.sram.input-save-demo.nes'), null)
})

test('battery import rolls back partial metadata writes on quota errors', async () => {
  const { importLibretroSave } = await import('./runtime/libretro-saves.js')
  for (const failAt of [1, 2, 3]) {
    const values = new Map([['xiaochao.libretro.sram.a.nes', 'OLD'], ['xiaochao.libretro.at.sram.a.nes', '10']])
    let writes = 0
    const storage = { getItem: k => values.get(k) ?? null, setItem: (k, v) => { if (++writes === failAt) throw Error('quota'); values.set(k, String(v)) }, removeItem: k => values.delete(k) }
    assert.throws(() => importLibretroSave({ gameKey: 'a.nes', files: [{ path: 'save.srm', data: 'NEW' }] }, { storage }), /quota/)
    assert.equal(values.get('xiaochao.libretro.sram.a.nes'), 'OLD')
    assert.equal(values.get('xiaochao.libretro.at.sram.a.nes'), '10')
    assert.equal(values.has('xiaochao.libretro.at.prefer-sram.a.nes'), false)
  }
})


function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial))
  return {
    get length() { return values.size },
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  }
}

test('libretro manual slots save, restore, export/import and remove', async () => {
  const { exportLibretroSave, importLibretroSave, listLibretroSaves, removeLibretroSave, removeLibretroSavesFor, restoreLibretroSave, saveLibretroSlot } = await import('./runtime/libretro-saves.js')
  const storage = memoryStorage()
  const slot = saveLibretroSlot('demo.nes', ' 通关前 ', { state: 'AQI=', sram: 'AwQ=' }, storage)
  assert.equal(slot.name, '通关前')
  assert.equal(slot.bytes, Math.floor((4 + 4) * 0.75))
  const [row] = listLibretroSaves(storage)
  assert.deepEqual([row.file, row.name, row.kind, row.value], ['demo.nes', '通关前', 'manual', 'AQI='])
  const pack = exportLibretroSave(row.key, storage)
  assert.deepEqual(pack.files.map((file) => [file.path, file.data]), [['save.srm', 'AwQ='], ['state.bin', 'AQI=']])
  restoreLibretroSave(row.key, storage)
  assert.equal(storage.getItem('xiaochao.libretro.state.demo.nes'), 'AQI=')
  assert.equal(storage.getItem('xiaochao.libretro.sram.demo.nes'), 'AwQ=')
  assert.ok(Number(storage.getItem('xiaochao.libretro.at.state.demo.nes')) > 0)
  assert.equal(storage.getItem('xiaochao.libretro.at.prefer-sram.demo.nes'), null)
  removeLibretroSave(row.key, storage)
  assert.equal(listLibretroSaves(storage).some((item) => item.key === row.key), false)

  const imported = importLibretroSave({ gameKey: 'other.gb', slot: '导入档', files: pack.files }, { storage })
  const importedRow = listLibretroSaves(storage).find((item) => item.key === imported.key)
  assert.deepEqual([importedRow.name, importedRow.file, importedRow.state, importedRow.sram], ['导入档', 'other.gb', 'AQI=', 'AwQ='])
  assert.equal(removeLibretroSavesFor('other.gb', storage), true)
  assert.equal(listLibretroSaves(storage).some((item) => item.file === 'other.gb'), false)

  const sramOnly = saveLibretroSlot('battery.nes', '电池', { sram: 'BQ==' }, storage)
  restoreLibretroSave(sramOnly.key, storage)
  assert.equal(storage.getItem('xiaochao.libretro.sram.battery.nes'), 'BQ==')
  assert.equal(storage.getItem('xiaochao.libretro.at.prefer-sram.battery.nes'), '1')
})

test('libretro library adapter exposes restore and lists manual slots', async () => {
  const { createLibretroLibraryAdapter } = await import('./runtime/save-adapters.js')
  const { saveLibretroSlot } = await import('./runtime/libretro-saves.js')
  const storage = memoryStorage()
  const slot = saveLibretroSlot('demo.nes', '手动', { state: 'AQI=' }, storage)
  storage.setItem('xiaochao.libretro.sram.demo.nes', 'BQ==')
  const adapter = createLibretroLibraryAdapter({ storage })
  assert.ok(adapter.capabilities.includes('restore'))
  const rows = await adapter.list()
  const manual = rows.find((row) => row.id === slot.key)
  assert.equal(manual.slot, '手动')
  assert.equal(manual.kind, 'manual')
  const auto = rows.find((row) => row.slot === '电池存档')
  assert.equal(auto.kind, 'auto', 'battery saves are listed as automatic rows')
  await adapter.restore(slot.key)
  assert.equal(storage.getItem('xiaochao.libretro.state.demo.nes'), 'AQI=')
})

test('copying a libretro manual slot through the adapter keeps both slots and uses the requested name', async () => {
  const { createLibretroLibraryAdapter } = await import('./runtime/save-adapters.js')
  const { listLibretroSaves, saveLibretroSlot } = await import('./runtime/libretro-saves.js')
  const storage = memoryStorage()
  const source = saveLibretroSlot('demo.nes', '通关前', { state: 'AQI=', sram: 'AwQ=' }, storage)
  const adapter = createLibretroLibraryAdapter({ storage })
  const payload = await adapter.exportSlot(source.key)
  const copied = await adapter.importSlot(payload, { name: '通关前 副本', replace: false })
  assert.equal(copied.name, '通关前 副本')
  assert.notEqual(copied.key, source.key)
  const slots = listLibretroSaves(storage).filter((row) => row.kind === 'manual')
  assert.deepEqual(slots.map((row) => row.name).sort(), ['通关前', '通关前 副本'])
  // A same-name import without replace keeps the existing slot and creates a numbered copy instead of overwriting it.
  const again = await adapter.importSlot(payload, { name: '通关前', replace: false })
  assert.equal(again.name, '通关前 2')
  assert.equal(listLibretroSaves(storage).filter((row) => row.kind === 'manual').length, 3)
  // Replacing is explicit and keeps one slot under that name.
  const replaced = await adapter.importSlot(payload, { name: '通关前', replace: true })
  assert.equal(replaced.name, '通关前')
  assert.equal(listLibretroSaves(storage).filter((row) => row.kind === 'manual' && row.name === '通关前').length, 1)
})

test('a manual slot cannot take an automatic save name', async () => {
  const { listLibretroSaves, saveLibretroSlot } = await import('./runtime/libretro-saves.js')
  const storage = memoryStorage()
  storage.setItem('xiaochao.libretro.sram.demo.nes', 'BQ==')
  const slot = saveLibretroSlot('demo.nes', '电池存档', { state: 'AQI=' }, storage)
  assert.equal(slot.name, '电池存档（手动）')
  const rows = listLibretroSaves(storage)
  assert.equal(rows.find((row) => row.key === slot.key).kind, 'manual')
  assert.equal(rows.find((row) => row.name === '电池存档').kind, 'auto')
  // Legacy slots created before the reserve check keep their payload but no longer show the automatic name.
  storage.setItem('xiaochao.libretro.slot.1.demo.nes', JSON.stringify({ file: 'demo.nes', name: '电池存档', at: 1, state: 'AQI=', sram: '' }))
  assert.equal(listLibretroSaves(storage).find((row) => row.key === 'xiaochao.libretro.slot.1.demo.nes').name, '电池存档（手动）')
})

test('importing a same-name slot beyond the numbered range still gets a unique name', async () => {
  const { importLibretroSave, listLibretroSaves } = await import('./runtime/libretro-saves.js')
  const storage = memoryStorage()
  for (let index = 1; index < 100; index += 1) {
    const name = index === 1 ? '同名' : `同名 ${index}`
    storage.setItem(`xiaochao.libretro.slot.${index}.demo.nes`, JSON.stringify({ file: 'demo.nes', name, at: index, state: 'AQI=', sram: '' }))
  }
  const imported = importLibretroSave({ gameKey: 'demo.nes', slot: '同名', files: [{ path: 'state.bin', data: 'Ag==' }] }, { storage, name: '同名', replace: false })
  assert.notEqual(imported.name, '同名')
  const manual = listLibretroSaves(storage).filter((row) => row.kind === 'manual')
  assert.equal(new Set(manual.map((row) => row.name)).size, manual.length)

  // An 80-character name that fills the field still gets a distinct name instead of looping forever.
  const longName = '长'.repeat(80)
  storage.setItem('xiaochao.libretro.slot.long.demo.nes', JSON.stringify({ file: 'demo.nes', name: longName, at: 1, state: 'AQI=', sram: '' }))
  const longImport = importLibretroSave({ gameKey: 'demo.nes', slot: longName, files: [{ path: 'state.bin', data: 'Ag==' }] }, { storage, name: longName, replace: false })
  assert.notEqual(longImport.name, longName)
  assert.ok(longImport.name.length <= 80)
})

test('the libretro runner hides EmulatorJS controls and disables its default bindings', async () => {
  const { readFileSync } = await import('node:fs')
  const html = readFileSync(new URL('../../../runtime/libretro/libretro-runner.html', import.meta.url), 'utf8')
  assert.match(html, /#game \.ejs_menu_bar,[\s\S]*?#game \.ejs_popup_container \{ display: none !important; \}/)
  assert.match(html, /window\.EJS_defaultControls = \{ 0: \{\}, 1: \{\}, 2: \{\}, 3: \{\} \}/)
  assert.match(html, /window\.EJS_Buttons\[name\] = false/)
  assert.match(html, /'virtual-gamepad': 'disabled'/)
  assert.match(html, /window\.EJS_disableLocalStorage = true/)
})
