import assert from 'node:assert/strict'
import test from 'node:test'
import { askStores, deriveStoreSummary, matchScore, readStoreGames, requestStoreSearch, searchGames, STORE_SEARCH, STORE_SEARCH_EVENT, takeStoreSearch } from './global-search.js'

const game = (name, extra = {}) => ({ kind: 'flash', file: `${name}.swf`, name, vendor: '', desc: '', local: false, ...extra })

test('a search splits what this device has from what the catalogue offers', () => {
  const found = searchGames([
    game('黄金矿工', { local: true }),
    game('金矿探险'),
    game('水果狂潮'),
  ], '矿')
  assert.deepEqual(found.local.map((row) => row.name), ['黄金矿工'])
  assert.deepEqual(found.online.map((row) => row.name), ['金矿探险'])
})

test('the closer the name, the higher the result', () => {
  const games = [game('大富翁之金矿'), game('金矿'), game('金矿探险'), game('宝藏', { desc: '挖金矿' })]
  assert.deepEqual(searchGames(games, '金矿').online.map((row) => row.name), ['金矿', '金矿探险', '大富翁之金矿', '宝藏'])
  assert.equal(matchScore(games[1], '金矿'), 4)
  assert.equal(matchScore(games[2], '金矿'), 3)
  assert.equal(matchScore(games[0], '金矿'), 2)
  assert.equal(matchScore(games[3], '金矿'), 1)
})

test('a search also answers on the maker, description and file name', () => {
  const maker = game('冒险岛', { vendor: '像素工坊' })
  const about = game('海底世界', { desc: '收集金矿与珍珠' })
  const file = game('无名', { file: 'gold-miner.swf' })
  assert.equal(matchScore(maker, '像素'), 1)
  assert.equal(matchScore(about, '金矿'), 1)
  assert.equal(matchScore(file, 'gold-miner'), 1)
  assert.deepEqual(searchGames([maker, about, file], '金矿').online.map((row) => row.name), ['海底世界'])
})

test('an empty query searches nothing instead of everything', () => {
  const found = searchGames([game('黄金矿工'), game('水果狂潮')], '   ')
  assert.deepEqual(found, { local: [], online: [] })
  assert.deepEqual(searchGames(null, '矿'), { local: [], online: [] })
})

test('each store is asked for the first page of the query', () => {
  for (const source of Object.values(STORE_SEARCH)) {
    const [path, search] = source.path('仙 剑').split('?')
    const params = new URLSearchParams(search)
    assert.equal(params.get('query'), '仙 剑')
    assert.equal(params.get('page'), '1')
    assert.match(path, /^\/__(flash|52java|homebrew)\/catalog$/)
    if (path === '/__homebrew/catalog') assert.ok(['NES', 'GB', 'GBC', 'GBA'].includes(params.get('platform')))
  }
})

test('each Homebrew platform answers with its own store group', () => {
  for (const [id, platform] of [['nes', 'NES'], ['gb', 'GB'], ['gbc', 'GBC'], ['gba', 'GBA']]) {
    const source = STORE_SEARCH[id]
    assert.ok(source)
    assert.match(source.path('pocket'), new RegExp(`platform=${platform}`))
    const rows = readStoreGames(id, { games: [{ slug: 'pocket-dragster', name: 'Pocket Dragster', license: 'GPL-3.0-only', developer: 'Jaensche', coverUrl: 'https://example.test/cover.png' }], pages: 3, total: null })
    assert.equal(rows.total, null)
    assert.equal(rows.pages, 3)
    assert.deepEqual(rows.games, [{ id: 'pocket-dragster', name: 'Pocket Dragster', meta: '授权 GPL-3.0-only · Jaensche', coverUrl: 'https://example.test/cover.png' }])
  }
})

test('each store answer becomes the same result row', () => {
  const flash = readStoreGames('flash-store', { games: [{ code: '0005-C3S4-AVA3', name: '原子对称', size: 2048, coverUrl: 'https://example.test/a.webp' }, { name: '没有编号' }], total: 41 })
  assert.equal(flash.total, 41)
  assert.deepEqual(flash.games, [{ id: '0005-C3S4-AVA3', name: '原子对称', meta: '2 KB', coverUrl: 'https://example.test/a.webp' }])
  const java = readStoreGames('store', { games: [{ id: '10388', name: '仙剑奇侠传', plays: 35059 }] })
  // The Java catalogue does not say how many it has: the first page of a longer list is not a total.
  assert.equal(java.total, null)
  assert.equal(java.pages, 1)
  assert.deepEqual(java.games, [{ id: '10388', name: '仙剑奇侠传', meta: '35,059 次下载', coverUrl: null }])
  assert.deepEqual(readStoreGames('store', { games: [{ id: '1' }] }).games, [])
  assert.deepEqual(readStoreGames('store', null).games, [])
  assert.equal(readStoreGames('store', { games: [], page: 1, pages: 2, total: null }).pages, 2)
})

test('one store failing never takes the other answers with it', async () => {
  const answer = (body, ok = true) => ({ ok, status: ok ? 200 : 502, json: async () => body })
  const groups = await askStores('仙剑', {
    fetchImpl: async (path) => {
      if (path.startsWith('/__52java/')) return answer({ games: [{ id: '10388', name: '仙剑奇侠传' }], page: 1, pages: 2, total: null })
      if (path.startsWith('/__homebrew/')) return answer({ games: [{ slug: 'demo', name: 'Demo' }], page: 1, pages: 1, total: 1 })
      return answer({ error: 'flash_catalog_unavailable' }, false)
    },
  })
  assert.equal(groups.length, Object.keys(STORE_SEARCH).length)
  const byId = Object.fromEntries(groups.map((group) => [group.id, group]))
  assert.equal(byId['flash-store'].failed, true)
  assert.deepEqual([byId.store.failed, byId.store.total, byId.store.pages], [false, null, 2])
  assert.deepEqual(byId.store.games.map((game) => game.name), ['仙剑奇侠传'])
  for (const id of ['nes', 'gb', 'gbc', 'gba']) assert.deepEqual([byId[id].failed, byId[id].total], [false, 1])
})

test('a store that never answers fails after the deadline', async () => {
  const groups = await askStores('仙剑', { deadlineMs: 10, fetchImpl: () => new Promise(() => {}) })
  assert.equal(groups.length, Object.keys(STORE_SEARCH).length)
  assert.ok(groups.every((group) => group.failed))
})

test('a replaced query is cancelled, a timed-out one is a failure', async () => {
  const abort = Object.assign(new Error('aborted'), { name: 'AbortError' })
  const groups = await askStores('仙剑', { fetchImpl: async () => { throw abort }, shouldCancel: () => true })
  assert.deepEqual(groups, [])
  const timedOut = await askStores('仙剑', { fetchImpl: async () => { throw abort }, shouldCancel: () => false })
  assert.equal(timedOut.length, Object.keys(STORE_SEARCH).length)
  assert.ok(timedOut.every((group) => group.failed && group.cancelled === false))
})

test('a store tab takes the waiting query once, and hears about it when already open', () => {
  const heard = []
  globalThis.CustomEvent = class { constructor(type, init) { this.type = type; this.detail = init?.detail } }
  globalThis.window = { dispatchEvent: (event) => { heard.push(event) } }
  try {
    requestStoreSearch('store', '仙剑')
    assert.deepEqual(heard.map((event) => [event.type, event.detail]), [[STORE_SEARCH_EVENT, { id: 'store', query: '仙剑' }]])
    assert.equal(takeStoreSearch('store'), '仙剑')
    assert.equal(takeStoreSearch('store'), null)
    assert.equal(takeStoreSearch('flash-store'), null)
  } finally {
    delete globalThis.CustomEvent
    delete globalThis.window
  }
})
test('a pending or offline search keeps the store count unknown and discards stale answers', () => {
  const groups = [{ games: [{ id: 'abc' }], total: 17, pages: 2 }]
  const stale = deriveStoreSummary({ term: 'old', groups }, 'new')
  const offline = deriveStoreSummary({ term: 'new', offline: true, groups }, 'new')
  assert.deepEqual(stale, { pending: true, offline: false, failed: false, count: 0, known: false, label: '—' })
  assert.deepEqual(offline, { pending: false, offline: true, failed: false, count: 0, known: false, label: '—' })
})

test('all empty answers are exact and one failed catalogue preserves the known lower bound', () => {
  const empty = { games: [], total: null, pages: 1 }
  const emptyGroups = Object.keys(STORE_SEARCH).map(() => ({ ...empty }))
  const known = deriveStoreSummary({ term: 'q', groups: emptyGroups }, 'q')
  assert.equal(known.label, '0')
  assert.equal(known.known, true)
  const partial = deriveStoreSummary({
    term: 'q', groups: [{ games: [{ id: 'x' }], total: null, pages: 2 }, { ...empty, failed: true }, ...emptyGroups.slice(2)],
  }, 'q')
  assert.equal(partial.label, '1+')
  assert.equal(partial.known, false)
  assert.equal(partial.failed, true)
})

test('a 200 response without a catalogue is a failure instead of an empty answer', async () => {
  const response = { ok: true, json: async () => ({ error: 'not_a_catalogue' }) }
  assert.ok((await askStores('游戏', { fetchImpl: async () => response })).every((group) => group.failed))
})
