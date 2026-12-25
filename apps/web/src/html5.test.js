import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { html5FileUrl, html5IsIsolatedOrigin, html5Sandbox, html5SaveKey, readHtml5Message, readHtml5Save, writeHtml5Save } from './html5.js'
import { exportHtml5Save, importHtml5Save, listHtml5Saves, removeHtml5Saves } from './runtime/html5-saves.js'

function memoryStorage() {
  const data = new Map()
  return {
    get length() { return data.size },
    key: (index) => [...data.keys()][index] ?? null,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  }
}

test('game bridge restores falsy saves only from its parent', () => {
  let receive
  const parent = { postMessage() {} }
  const window = { parent, addEventListener: (name, handler) => { if (name === 'message') receive = handler } }
  runInNewContext(readFileSync(new URL('../../../games/html5/bridge.js', import.meta.url), 'utf8'), { window })
  const saves = []
  window.XiaochaoHTML5.ready((save) => saves.push(save))
  receive({ source: {}, data: { source: 'xiaochao-app', type: 'save-data', payload: 123 } })
  for (const payload of [false, 0, '', null]) receive({ source: parent, data: { source: 'xiaochao-app', type: 'save-data', payload } })
  assert.deepEqual(saves, [false, 0, '', null])
})

test('game bridge accepts mapped input only from the parent and unsubscribes', () => {
  let receive
  const parent = { postMessage() {} }
  const window = { parent, addEventListener: (name, handler) => { if (name === 'message') receive = handler } }
  runInNewContext(readFileSync(new URL('../../../games/html5/bridge.js', import.meta.url), 'utf8'), { window })
  const received = []
  const unsubscribe = window.XiaochaoHTML5.onInput((input) => received.push([input.code, input.pressed]))
  const event = (source, payload) => receive({ source, data: { source: 'xiaochao-app', type: 'input', payload } })
  event({}, { code: 'ArrowUp', pressed: true })
  event(parent, { code: 'ArrowUp', pressed: true })
  event(parent, { code: 'ArrowUp', pressed: false })
  event(parent, { code: 'ArrowUp', pressed: 'true' })
  unsubscribe()
  event(parent, { code: 'ArrowUp', pressed: true })
  assert.deepEqual(received, [['ArrowUp', true], ['ArrowUp', false]])
})

test('HTML5 frames stay inside the catalogue folder', () => {
  assert.equal(html5FileUrl('demo/index.html'), '/html5-games/demo/index.html')
  assert.equal(html5FileUrl('demo/index.html', 'http://127.0.0.1:8115'), 'http://127.0.0.1:8115/html5-games/demo/index.html')
  assert.equal(html5FileUrl('demo/index.html', 'https://games.example.com/'), 'https://games.example.com/html5-games/demo/index.html')
  assert.equal(html5FileUrl('demo/index.html', 'javascript:alert(1)'), null)
  assert.equal(html5FileUrl('demo/index.html', 'not a url'), null)
  assert.equal(html5FileUrl('my game/index.html'), null)
  assert.equal(html5FileUrl('../secrets/index.html'), null)
  assert.equal(html5FileUrl('/absolute/index.html'), null)
  assert.equal(html5FileUrl('demo/other.html'), null)
  assert.equal(html5FileUrl(''), null)
  assert.equal(html5FileUrl(null), null)
})

test('a separate game origin keeps same-origin inside the frame but not with the app', () => {
  assert.equal(html5IsIsolatedOrigin('http://127.0.0.1:8115', 'http://127.0.0.1:8114'), true)
  assert.equal(html5IsIsolatedOrigin('http://127.0.0.1:8114', 'http://127.0.0.1:8114'), false)
  assert.equal(html5Sandbox('http://127.0.0.1:8115', 'http://127.0.0.1:8114'), 'allow-scripts allow-same-origin allow-pointer-lock allow-forms')
  assert.equal(html5Sandbox('', 'http://127.0.0.1:8114'), 'allow-scripts allow-pointer-lock allow-forms')
  assert.equal(html5Sandbox('javascript:alert(1)', 'http://127.0.0.1:8114'), 'allow-scripts allow-pointer-lock allow-forms')
})

test('HTML5 saves are per game and tolerate broken JSON', () => {
  assert.equal(html5SaveKey('demo/index.html'), 'xiaochao.html5.save.demo/index.html')
  assert.deepEqual(readHtml5Save('{"count":3}'), { count: 3 })
  assert.deepEqual(readHtml5Save('42'), 42)
  assert.equal(readHtml5Save('{'), null)
  assert.equal(readHtml5Save(''), null)
  const data = new Map()
  const storage = { setItem: (key, value) => data.set(key, value) }
  assert.equal(writeHtml5Save(storage, 'demo/index.html', { count: 4 }), true)
  assert.equal(data.get('xiaochao.html5.save.demo/index.html'), '{"count":4}')
  assert.equal(writeHtml5Save({ setItem: () => { throw new Error('quota') } }, 'demo/index.html', {}), false)
})

test('only bridge messages with the expected source and type are read', () => {
  assert.deepEqual(readHtml5Message({ source: 'xiaochao-html5', type: 'save-write', payload: { n: 1 } }), { type: 'save-write', payload: { n: 1 } })
  assert.deepEqual(readHtml5Message({ source: 'xiaochao-html5', type: 'quit' }), { type: 'quit', payload: undefined })
  assert.equal(readHtml5Message({ source: 'other', type: 'save-write' }), null)
  assert.equal(readHtml5Message({ source: 'xiaochao-html5', type: 'eval' }), null)
  assert.equal(readHtml5Message(null), null)
})
test('HTML5 saves list, export, import and remove through one key per game', () => {
  const storage = memoryStorage()
  writeHtml5Save(storage, 'demo/index.html', { count: 7, best: 7 })
  const rows = listHtml5Saves(storage)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].file, 'demo/index.html')
  assert.deepEqual(rows[0].value, { count: 7, best: 7 })
  assert.ok(rows[0].at > 0)

  const pkg = exportHtml5Save(html5SaveKey('demo/index.html'), storage)
  assert.equal(pkg.platform, 'html5')
  assert.equal(pkg.gameKey, 'demo/index.html')
  assert.equal(pkg.files[0].path, 'save.json')

  const other = memoryStorage()
  importHtml5Save(pkg, { storage: other })
  assert.deepEqual(listHtml5Saves(other)[0].value, { count: 7, best: 7 })

  assert.equal(removeHtml5Saves(html5SaveKey('demo/index.html'), storage), true)
  assert.equal(listHtml5Saves(storage).length, 0)
})

test('HTML5 import refuses payloads without a game or a readable save', () => {
  const storage = memoryStorage()
  assert.throws(() => importHtml5Save({ files: [] }, { storage }), /游戏标识/)
  assert.throws(() => importHtml5Save({ gameKey: 'demo/index.html', files: [] }, { storage }), /存档内容/)
  assert.throws(() => importHtml5Save({ gameKey: 'demo/index.html', files: [{ path: 'save.json', data: 'e30=', encoding: 'binary' }] }, { storage }), /存档内容/)
})
