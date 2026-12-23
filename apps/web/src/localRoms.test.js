import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  MAX_ROM_BYTES, ROM_ACCEPT, gameFromRecord, romCoreForSystem, romDisplayName, romSystemForFile, saveKeyForRecord, validateRom,
} from './localRoms.js'
import { libretroRunnerUrl, libretroSaveKey } from './libretro.js'
import { resolveGameForSave } from './continue-playing.js'
import { canInstall } from './download-install.js'

const fixture = (name) => readFileSync(new URL(`../../../games/libretro/${name}`, import.meta.url))
const blob = (name) => new Blob([fixture(name)])

test('ROM validation accepts the bundled NES/GB/GBC/GBA cartridges and rejects other files', async () => {
  assert.deepEqual(await validateRom(blob('input-save-demo.nes'), 'input-save-demo.nes'), { system: 'nes', core: 'fceumm' })
  assert.deepEqual(await validateRom(blob('dmg-acid2.gb'), 'game.GB'), { system: 'gb', core: 'mgba' })
  assert.deepEqual(await validateRom(blob('cgb-acid2.gbc'), 'color.gbc'), { system: 'gbc', core: 'mgba' })
  assert.deepEqual(await validateRom(blob('stripes.gba'), 'stripes.gba'), { system: 'gba', core: 'mgba' })
  await assert.rejects(() => validateRom(new Blob(['text']), 'readme.txt'), (error) => error.code === 'unsupported_file')
  await assert.rejects(() => validateRom(new Blob(['<html>not a rom</html>']), 'fake.nes'), (error) => error.code === 'invalid_rom')
  await assert.rejects(() => validateRom(new Blob([]), 'empty.gb'), (error) => error.code === 'invalid_file')
  await assert.rejects(() => validateRom({ size: 10 }, 'fake.gb'), (error) => error.code === 'invalid_file')
  await assert.rejects(() => validateRom(new Blob([new Uint8Array(MAX_ROM_BYTES + 1)]), 'huge.gba'), (error) => error.code === 'too_large')
  assert.equal(ROM_ACCEPT, '.nes,.gb,.gbc,.gba')
  assert.equal(romSystemForFile('A.GBA'), 'gba')
  assert.equal(romSystemForFile('A.fds'), null)
  assert.equal(romCoreForSystem('nes'), 'fceumm')
  assert.equal(romCoreForSystem('gbc'), 'mgba')
  assert.equal(romDisplayName('folder/My Game.gb'), 'My Game')
})

test('local ROM save keys are namespaced and keep catalogue file names compatible', () => {
  assert.equal(libretroSaveKey({ kind: 'libretro', file: 'input-save-demo.nes', local: false }), 'input-save-demo.nes')
  assert.equal(libretroSaveKey({ kind: 'libretro', file: 'record-1', local: true }), 'local:record-1')
  assert.equal(libretroSaveKey({ kind: 'libretro', file: '../bad', local: true }), '')
  assert.equal(libretroSaveKey('demo.gb'), 'demo.gb')
  assert.equal(saveKeyForRecord({ id: 'record-1' }), 'local:record-1')

  assert.equal(libretroRunnerUrl('input-save-demo.nes'), '/libretro-runner.html?game=input-save-demo.nes')
  assert.equal(libretroRunnerUrl({ kind: 'libretro', file: 'input-save-demo.nes', local: false }), '/libretro-runner.html?game=input-save-demo.nes')
  assert.equal(libretroRunnerUrl({ kind: 'libretro', file: 'record-1', local: true }), null)
  const url = libretroRunnerUrl({ kind: 'libretro', file: 'record-1', local: true, system: 'gbc' },
    { romUrl: 'blob:http://localhost/rom', saveKey: 'local:record-1' })
  assert.equal(url, '/libretro-runner.html?game=record-1&rom=blob%3Ahttp%3A%2F%2Flocalhost%2From&key=local%3Arecord-1&system=gbc')
  assert.equal(libretroRunnerUrl({ file: 'record-1', local: true }, { romUrl: 'javascript:alert(1)' }), null)
})

test('local ROM records become library games and resolve their isolated save key', () => {
  const record = {
    id: 'record-1', name: 'My Imported Game', developer: 'Maker', description: 'desc', size: 1024, system: 'gb', core: 'mgba',
    coverUrl: '', sourceUrl: 'https://example.invalid/game', slug: 'demo', storeFile: 'game.gb', dedupeKey: 'homebrew:demo:game.gb',
    license: 'MIT',
  }
  const game = gameFromRecord(record)
  assert.deepEqual(game, {
    kind: 'libretro', file: 'record-1', name: 'My Imported Game', vendor: 'Maker', desc: 'desc', size: 1024, iconUrl: null,
    local: true, system: 'gb', core: 'mgba', sourceUrl: 'https://example.invalid/game', sourceId: 'demo', slug: 'demo',
    storeFile: 'game.gb', dedupeKey: 'homebrew:demo:game.gb', license: 'MIT',
  })
  const resolved = resolveGameForSave({ platform: 'libretro', gameKey: 'local:record-1' }, [game, { kind: 'libretro', file: 'other', local: false }])
  assert.equal(resolved, game)
  assert.equal(resolveGameForSave({ platform: 'libretro', gameKey: 'input-save-demo.nes' }, [game]), null)
})


test('the download center recognizes the homebrew ROM installer', () => {
  assert.equal(canInstall({ installer: { type: 'libretro-homebrew' } }), true)
  assert.equal(canInstall({ installer: { type: 'j2me' } }), true)
  assert.equal(canInstall({ installer: null }), false)
})
