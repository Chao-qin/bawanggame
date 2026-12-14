import assert from 'node:assert/strict'
import test from 'node:test'
import { createdSlots, rollbackImportSnapshot } from './save-import.js'

test('created slots are the plan items without a local row', () => {
  const plan = { apply: [
    { slot: { platform: 'html5', gameKey: 'new/game.html', slot: '当前存档' }, local: null },
    { slot: { platform: 'flash', gameKey: 'old.swf', slot: '存档 1' }, local: { id: 'flash:1' } },
  ] }
  assert.deepEqual(createdSlots(plan), [{ platform: 'html5', gameKey: 'new/game.html', slot: '当前存档' }])
})

test('a snapshot without a package only removes the slots it created', async () => {
  const rows = [
    { platform: 'html5', gameKey: 'new/game.html', slot: '当前存档', id: 'html5:new' },
    { platform: 'flash', gameKey: 'old.swf', slot: '存档 1', id: 'flash:old' },
  ]
  const removed = []
  const catalog = {
    list: async () => rows,
    remove: async ({ platform, id }) => { removed.push(`${platform}:${id}`) },
  }
  await rollbackImportSnapshot({ package: null, created: [{ platform: 'html5', gameKey: 'new/game.html', slot: '当前存档' }] }, catalog)
  assert.deepEqual(removed, ['html5:html5:new'])
})
