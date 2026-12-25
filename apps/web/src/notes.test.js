import assert from 'node:assert/strict'
import test from 'node:test'
import { noteCount, noteKey, NOTES_KEY, readNote, removeNote, writeNote, NOTE_MAX } from './notes.js'

function memory(initial = {}) {
  const values = new Map(Object.entries(initial))
  return { values, getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }
}

test('notes are per game and empty text deletes the entry', () => {
  const storage = memory()
  const game = { kind: 'j2me', file: 'a.jar', local: true }
  assert.equal(readNote(game, storage), '')
  writeNote(game, '  第三关有隐藏门  ', storage, () => 10)
  assert.equal(readNote(game, storage), '第三关有隐藏门')
  assert.equal(noteCount(storage), 1)
  writeNote(game, '   ', storage)
  assert.equal(readNote(game, storage), '')
  assert.equal(noteCount(storage), 0)
})

test('a note is capped and another game has its own', () => {
  const storage = memory()
  writeNote({ kind: 'flash', file: 'a.swf' }, '字'.repeat(NOTE_MAX + 50), storage)
  assert.equal(Array.from(readNote({ kind: 'flash', file: 'a.swf' }, storage)).length, NOTE_MAX)
  assert.equal(readNote({ kind: 'flash', file: 'b.swf' }, storage), '')
  removeNote({ kind: 'flash', file: 'a.swf' }, storage)
  assert.equal(noteCount(storage), 0)
})

test('a corrupt note store reads as empty', () => {
  const storage = memory({ [NOTES_KEY]: '[]' })
  assert.equal(noteCount(storage), 0)
  assert.equal(noteKey({ kind: 'html5', file: 'x', local: false }), 'html5:server:x')
})