import assert from 'node:assert/strict'
import test from 'node:test'
import {
  absolutePlayUrl,
  buildPlayRoute,
  directSource,
  flashStoreCode,
  shareOrigin,
  shareRoute,
  shareSource,
  shortcutRoute,
  sourceFromQuery,
} from './share-links.js'

const jar = { kind: 'j2me', file: '仙剑.jar', name: '仙剑', local: false }
const storeJar = { ...jar, local: true, sourceId: 12, file: '仙剑-1.jar' }
const importedJar = { ...jar, local: true, file: '仙剑-2.jar' }
const bundledFlash = { kind: 'flash', file: 'sample-game.swf', name: 'Star Catcher', local: false }
const storeFlash = { kind: 'flash', file: 'uuid-1', name: 'Flash 游戏', local: true, sourceUrl: 'https://bawanggame.asia/__flash/download/AB-12' }
const directSwf = { kind: 'flash', file: 'uuid-2', name: '直链', local: true, sourceUrl: 'https://games.example/play.swf' }
const localFlash = { kind: 'flash', file: 'uuid-3', name: '本机文件', local: true, sourceUrl: '' }
const mrp = { kind: 'maopao', file: 'game.mrp', name: '冒泡', local: false }

test('recognizes a Flash store code in both the site-relative and app-stable addresses', () => {
  assert.equal(flashStoreCode('/__flash/download/abc-1'), 'ABC-1')
  assert.equal(flashStoreCode('https://app.xiaochao.invalid/__flash/download/abc-2'), 'ABC-2')
  assert.equal(flashStoreCode('/__flash/download/abc-1/'), 'ABC-1')
  assert.equal(flashStoreCode('/other/abc'), '')
  assert.equal(flashStoreCode(''), '')
})

test('names the source a receiver can download from, and nothing when a local file has none', () => {
  assert.deepEqual(shareSource(jar), { src: 'jar' })
  assert.deepEqual(shareSource(storeJar), { src: 'store', id: '12' })
  assert.equal(shareSource(importedJar), null)
  assert.deepEqual(shareSource(bundledFlash), { src: 'bundled' })
  assert.deepEqual(shareSource(storeFlash), { src: 'flash', code: 'AB-12' })
  assert.deepEqual(shareSource(directSwf), { src: 'swf', url: 'https://games.example/play.swf' })
  assert.equal(shareSource(localFlash), null)
  assert.deepEqual(shareSource(mrp), { src: 'mrp' })
})

test('a share route never says local=1 and carries its source fields', () => {
  const route = shareRoute(storeJar, 'j2me')
  assert.match(route, /^\/play\/j2me\//)
  const params = new URLSearchParams(route.split('?')[1])
  assert.equal(params.get('local'), null)
  assert.equal(params.get('src'), 'store')
  assert.equal(params.get('id'), '12')
  assert.equal(params.get('tab'), 'j2me')

  const flash = shareRoute(storeFlash, 'flash')
  const flashParams = new URLSearchParams(flash.split('?')[1])
  assert.equal(flashParams.get('src'), 'flash')
  assert.equal(flashParams.get('code'), 'AB-12')
  assert.equal(flashParams.get('local'), null)
  assert.equal(shareRoute(importedJar, 'j2me'), '')
})

test('a same-device shortcut keeps the local bytes when there is no online source', () => {
  const route = shortcutRoute(importedJar, 'j2me')
  const params = new URLSearchParams(route.split('?')[1])
  assert.equal(params.get('local'), '1')
  assert.equal(params.get('src'), null)
  // A store game's shortcut prefers the recoverable source.
  const recovered = shortcutRoute(storeJar, 'j2me')
  assert.equal(new URLSearchParams(recovered.split('?')[1]).get('src'), 'store')
  assert.equal(new URLSearchParams(recovered.split('?')[1]).get('local'), null)
})

test('builds and reads the source fields of a route', () => {
  assert.equal(buildPlayRoute({ kind: 'j2me', file: 'a b.jar', name: '名字', local: true, src: 'store', sourceId: '9' }, 'j2me'),
    '/play/j2me/a%20b.jar?tab=j2me&name=%E5%90%8D%E5%AD%97&local=1&src=store&id=9')
  const query = new URLSearchParams('src=store&id=9&url=https%3A%2F%2Fx%2Fa.swf&code=ab-1')
  assert.deepEqual(sourceFromQuery(query), { src: 'store', sourceId: '9', sourceUrl: 'https://x/a.swf', storeCode: 'AB-1' })
  assert.deepEqual(sourceFromQuery(new URLSearchParams('id=9')), { src: '', sourceId: '9', sourceUrl: '', storeCode: '' })
  assert.equal(sourceFromQuery(new URLSearchParams('name=x')), null)
})

test('classifies what a direct link needs before it can play', () => {
  assert.equal(directSource(jar), 'jar')
  assert.equal(directSource({ ...storeJar, src: 'store' }), 'store')
  assert.equal(directSource({ ...storeFlash, src: 'flash' }), 'flash')
  assert.equal(directSource(importedJar), 'local')
  assert.equal(directSource(bundledFlash), 'bundled')
  assert.equal(directSource(mrp), 'mrp')
  assert.equal(directSource({ kind: 'html5', file: 'demo/index.html', name: 'HTML5' }), 'html5')
  assert.equal(directSource({ kind: 'libretro', file: 'input-save-demo.nes', name: 'NES' }), 'libretro')
})

test('links point at the public site from local dev, the app and the packaged page', () => {
  assert.equal(shareOrigin({ protocol: 'http:', hostname: '127.0.0.1', host: '127.0.0.1:5173' }), 'https://bawanggame.asia')
  assert.equal(shareOrigin({ protocol: 'http:', hostname: 'localhost', host: 'localhost:8080' }), 'https://bawanggame.asia')
  assert.equal(shareOrigin({ protocol: 'https:', hostname: 'bawanggame.asia', host: 'bawanggame.asia' }), 'https://bawanggame.asia')
  assert.equal(shareOrigin({ protocol: 'https:', hostname: 'games.example', host: 'games.example' }), 'https://games.example')
  assert.equal(shareOrigin({ protocol: 'https:', hostname: 'games.example', host: 'games.example' }, 'https://other.example/'), 'https://other.example')
  assert.equal(absolutePlayUrl('/play/j2me/a.jar', { protocol: 'http:', hostname: 'localhost', host: 'localhost:8080' }), 'https://bawanggame.asia/#/play/j2me/a.jar')
})
