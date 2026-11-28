import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

const source = readFileSync(new URL('./screen.js', import.meta.url), 'utf8')

function loadScreenSetup() {
  const context = {
    Settings: { portrait: [[128, 128], [128, 160], [176, 208], [176, 220], [240, 320], [360, 640]] },
    ZipFile: function () { this.directory = {} },
    config: {},
  }
  vm.runInNewContext(source + '\nthis.ScreenSetup = ScreenSetup;', context)
  return context.ScreenSetup
}

test('the phone model in the MIDlet-1 class name picks the resolution', () => {
  const screen = loadScreenSetup()
  const result = screen.detect('魔塔.jar', new Uint8Array(0), {
    'MIDlet-Name': '魔塔',
    'MIDlet-1': '魔塔,/icon.png,DemonTower_N7610.DemonTower',
  })
  assert.equal(result.best, '176x208')
})

test('a model number glued to other letters or digits is not a phone model', () => {
  const screen = loadScreenSetup()
  for (const cls of ['Main7610x', 'Game.N76100', 'xn7610.Main']) {
    const result = screen.detect('game.jar', new Uint8Array(0), { 'MIDlet-1': `Game,/i.png,${cls}` })
    assert.equal(result.best, null, cls)
  }
})
