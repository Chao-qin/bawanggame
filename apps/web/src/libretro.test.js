import assert from 'node:assert/strict'
import test from 'node:test'
import { libretroFile, libretroRunnerUrl, libretroSramKey, libretroStateKey, readLibretroMessage } from './libretro.js'

test('libretro runner URLs stay inside the catalogue', () => {
  assert.equal(libretroFile('input-save-demo.nes'), 'input-save-demo.nes')
  assert.equal(libretroFile('../secret.nes'), null)
  assert.equal(libretroFile('demo.txt'), null)
  assert.equal(libretroRunnerUrl('input-save-demo.nes'), '/libretro-runner.html?game=input-save-demo.nes')
  assert.equal(libretroRunnerUrl('my demo.nes'), null)
})

test('libretro saves are per ROM and messages are bounded to three types', () => {
  assert.equal(libretroSramKey('a.nes'), 'xiaochao.libretro.sram.a.nes')
  assert.equal(libretroStateKey('a.nes'), 'xiaochao.libretro.state.a.nes')
  assert.deepEqual(readLibretroMessage({ source: 'xiaochao-libretro', type: 'ready' }), { type: 'ready', payload: undefined })
  assert.deepEqual(readLibretroMessage({ source: 'xiaochao-libretro', type: 'sram', payload: 'AA==' }), { type: 'sram', payload: 'AA==' })
  assert.equal(readLibretroMessage({ source: 'other', type: 'sram' }), null)
  assert.equal(readLibretroMessage({ source: 'xiaochao-libretro', type: 'eval' }), null)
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
  assert.equal(storage.getItem('xiaochao.libretro.at.demo.nes'), '1700000000000')
})
