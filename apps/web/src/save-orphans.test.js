import assert from 'node:assert/strict'
import test from 'node:test'
import { gameMissing, groupMissing, installedGameKeys, installedKeyFor, saveKey } from './save-orphans.js'

test('save and installed keys meet for Java and Flash', () => {
  assert.equal(saveKey({ platform: 'j2me', gameKey: 'a_jar' }), 'j2me:a_jar')
  assert.equal(installedKeyFor('j2me', 'a jar'), 'j2me:a_20jar')
  assert.equal(saveKey({ platform: 'flash', gameKey: 'flash:one' }), 'flash:one')
  assert.equal(installedKeyFor('flash', 'one'), 'flash:one')
})

test('only the Java library can report a missing game; Flash server saves are never orphaned', () => {
  const installed = new Set(['j2me:a_jar', 'flash:one'])
  assert.equal(gameMissing('j2me', 'a_jar', installed), false)
  assert.equal(gameMissing('j2me', 'gone', installed), true)
  assert.equal(gameMissing('flash', 'flash:gone', installed), null)
  assert.equal(gameMissing('html5', 'anything', installed), null)
  assert.equal(gameMissing('j2me', 'a_jar', null), null)
  assert.equal(groupMissing({ platform: 'flash', gameKey: 'flash:one' }, installed), false)
  assert.equal(groupMissing({ platform: 'flash', gameKey: 'flash:gone' }, installed), false)
})

test('the installed set comes from the local game lists and survives a failed source', async () => {
  const keys = await installedGameKeys({
    LocalJars: { list: async () => [{ file: 'a jar' }, { file: 'b.jar' }] },
    listFlash: async () => ({ records: [{ id: 'one' }] }),
  })
  assert.deepEqual([...keys].sort(), ['flash:one', 'j2me:a_20jar', 'j2me:b.jar'])
  const failed = await installedGameKeys({
    LocalJars: { list: async () => { throw new Error('no jars') } },
    listFlash: async () => { throw new Error('no flash') },
  })
  assert.equal(failed.size, 0)
})