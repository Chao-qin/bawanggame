import assert from 'node:assert/strict'
import test from 'node:test'
import { j2meStorageId, resolveGameForSave } from './continue-playing.js'

const games = [
  { kind: 'j2me', file: '三国赵云传之初出茅庐-2.jar', name: '三国赵云传' },
  { kind: 'flash', file: 'sample-game.swf', name: 'Sample' },
  { kind: 'maopao', file: '1000_240320_gld.mrp', name: '冒泡游戏' },
  { kind: 'html5', file: 'demo/index.html', name: '像素计数器' },
]

test('j2me storage ids keep CJK files distinct and match the runtime', () => {
  assert.equal(j2meStorageId('a b.jar'), 'a_20b.jar')
  assert.notEqual(j2meStorageId('三国.jar'), j2meStorageId('四国.jar'))
  assert.equal(j2meStorageId('三国.jar'), j2meStorageId('三国.jar'))
})

test('a save row resolves to the game in the current library', () => {
  assert.equal(resolveGameForSave({ platform: 'j2me', gameKey: j2meStorageId(games[0].file) }, games).name, '三国赵云传')
  assert.equal(resolveGameForSave({ platform: 'flash', gameKey: 'flash:sample-game.swf' }, games).name, 'Sample')
  assert.equal(resolveGameForSave({ platform: 'mrp', gameKey: 'mrp:1000_240320_gld.mrp' }, games).name, '冒泡游戏')
  assert.equal(resolveGameForSave({ platform: 'html5', gameKey: 'demo/index.html' }, games).name, '像素计数器')
  assert.equal(resolveGameForSave({ platform: 'flash', gameKey: 'flash:missing.swf' }, games), null)
  assert.equal(resolveGameForSave(null, games), null)
})