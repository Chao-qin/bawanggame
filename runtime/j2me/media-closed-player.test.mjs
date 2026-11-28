import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

// The DirectMIDI time natives, from getPlayer() up to nStart.
const source = readFileSync(new URL('./kernel/midp/media.js', import.meta.url), 'utf8')
const natives = source.slice(source.indexOf('function getPlayer(handle)'), source.indexOf('Native["com/sun/mmedia/DirectMIDI.nStart.(I)V"]'))

test('the time natives answer TIME_UNKNOWN for a player closed meanwhile instead of throwing', () => {
  const context = {
    Native: {},
    Media: { PlayerCache: { 7: { getMediaTime: () => 1234, getDuration: () => 99, setMediaTime: (t) => t } } },
    J2ME: { returnLongValue: (v) => v, longToNumber: (l) => l },
  }
  vm.createContext(context)
  vm.runInContext(natives, context)
  const call = (name, ...args) => context.Native['com/sun/mmedia/DirectMIDI.' + name](0, ...args)
  assert.equal(call('ndoGetMediaTime.(I)J', 7), 1234)
  assert.equal(call('ndoGetDuration.(I)J', 7), 99)
  assert.equal(call('ndoGetMediaTime.(I)J', 8), -1)
  assert.equal(call('ndoGetDuration.(I)J', 8), -1)
  assert.equal(call('ndoSetMediaTime.(IJ)J', 8, 5, 0), -1)
})
