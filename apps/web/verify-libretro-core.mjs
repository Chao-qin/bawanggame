// Real libretro contract check: a browser core (FCEUmm) boots a self-written NES ROM, takes input, keeps battery SRAM,
// saves/restores a state, and unloads. Run with: pnpm verify:libretro-core
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { LibretroHost } from 'romdev-core-host'
import * as core from 'romdev-core-fceumm'

const romPath = fileURLToPath(new URL('../../games/libretro/input-save-demo.nes', import.meta.url))
const romBytes = readFileSync(romPath)

async function boot() {
  const host = new LibretroHost()
  await host.loadCore(core.core.jsPath, core.core.wasmPath)
  await host.loadMedia({ platform: 'nes', bytes: romBytes, name: 'input-save-demo.nes' })
  host.stepFrames(10)
  return host
}

const press = (host) => {
  host.setInput({ ports: [{ a: true }] })
  host.stepFrames(3)
  host.setInput({ ports: [{}] })
  host.stepFrames(3)
}
const sram = (host) => Array.from(host.readMemory('save_ram', 0, 4))
const backdrop = (host) => host.readMemory('nes_palette', 3, 1)[0]
const pixel = (host) => {
  const shot = host.screenshotRgba()
  return `${shot.rgba[0]},${shot.rgba[1]},${shot.rgba[2]}`
}

const host = await boot()
const status = host.getStatus()
assert.equal(status.loaded, true)
assert.equal(status.fbWidth, 256)
assert.equal(status.fbHeight, 224)
assert.equal(host.regionSize('save_ram'), 8192)
const first = pixel(host)
assert.ok(first !== '0,0,0', 'the ROM draws a frame')
assert.equal(sram(host)[0], 0, 'fresh battery RAM starts empty')
justLog('BOOT', `core=${core.core.name} frame=${status.fbWidth}x${status.fbHeight} sram=${host.regionSize('save_ram')}`)

press(host)
assert.equal(sram(host)[0], 1, 'A press is stored in battery RAM')
assert.notEqual(pixel(host), first, 'input changes what is drawn')
justLog('INPUT', `A -> sram=${sram(host)[0]} pixel=${pixel(host)} backdrop=${backdrop(host)}`)

const beforeState = pixel(host)
const blob = host.serializeState()
press(host)
assert.equal(sram(host)[0], 2, 'a second press increments')
host.unserializeState(blob)
host.stepFrames(1)
assert.equal(sram(host)[0], 1, 'state restore rolls the save back')
assert.equal(pixel(host), beforeState, 'state restore puts the same picture back')
justLog('STATE', `blob=${blob.length} restoredSram=${sram(host)[0]}`)

host.reset()
host.stepFrames(10)
assert.equal(sram(host)[0], 1, 'reset keeps battery RAM')
press(host)
assert.equal(sram(host)[0], 2, 'the ROM reloads the counter from battery RAM')
justLog('RESET', `sram=${sram(host)[0]}`)

const saved = Uint8Array.from(host.readMemory('save_ram', 0, host.regionSize('save_ram')))
host.unloadMedia()
assert.equal(host.getStatus().loaded, false, 'unload releases the game')

const second = await boot()
second.writeMemory('save_ram', 0, saved)
second.reset()
second.stepFrames(10)
assert.equal(sram(second)[0], 2, 'battery RAM written back boots with the old count')
press(second)
assert.equal(sram(second)[0], 3, 'and continues from it')
second.unloadMedia()
justLog('PERSIST', `restoredSram=2 continuedSram=3`)

console.log('PASS LIBRETRO-1 FCEUmm boots the test ROM and draws')
console.log('PASS LIBRETRO-2 input reaches the core and changes battery RAM')
console.log('PASS LIBRETRO-3 save state restores RAM and frame')
console.log('PASS LIBRETRO-4 reset reloads battery RAM')
console.log('PASS LIBRETRO-5 unload/reload with external battery RAM keeps progress')

function justLog(label, text) {
  console.log(`${label.padEnd(7)} ${text}`)
}