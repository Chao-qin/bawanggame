// Local game collections: named groups built from favourites, stored with enough data to open a game again.
export const COLLECTIONS_KEY = 'xiaochao.collections.v1'
export const COLLECTION_NAME_MAX = 20
export const MAX_COLLECTIONS = 50
const MAX_GAMES = 100

const keyOf = (game) => `${game?.kind || ''}:${game?.local ? 'local' : 'server'}:${game?.file || ''}`

function read(storage) {
  try {
    const value = JSON.parse(storage?.getItem(COLLECTIONS_KEY) || '[]')
    return Array.isArray(value) ? value.filter((item) => item && typeof item.id === 'string' && typeof item.name === 'string') : []
  } catch { return [] }
}

function save(storage, list) {
  try { storage?.setItem(COLLECTIONS_KEY, JSON.stringify(list.slice(0, MAX_COLLECTIONS))) } catch {}
}

const snapshot = (game) => ({
  kind: game.kind, file: game.file, name: game.name || game.file,
  vendor: game.vendor || '', size: Number(game.size) || 0, local: !!game.local, src: game.src || '',
})

export function listCollections(storage = globalThis.localStorage) {
  return read(storage).slice().sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0))
}

export function getCollection(id, storage = globalThis.localStorage) {
  return read(storage).find((item) => item.id === id) || null
}

export function createCollection(name, games = [], storage = globalThis.localStorage, now = Date.now) {
  const clean = String(name ?? '').trim().slice(0, COLLECTION_NAME_MAX)
  if (!clean) return { ok: false, error: '合集需要名字' }
  const list = read(storage)
  const seen = new Set()
  const items = []
  for (const game of games) {
    const key = keyOf(game)
    if (!game?.file || seen.has(key)) continue
    seen.add(key)
    items.push(snapshot(game))
  }
  const record = { id: `c-${now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, name: clean, games: items.slice(0, MAX_GAMES), createdAt: now(), updatedAt: now() }
  save(storage, [record, ...list])
  return { ok: true, collection: record }
}

export function renameCollection(id, name, storage = globalThis.localStorage, now = Date.now) {
  const clean = String(name ?? '').trim().slice(0, COLLECTION_NAME_MAX)
  if (!clean) return { ok: false, error: '合集需要名字' }
  const list = read(storage)
  const found = list.find((item) => item.id === id)
  if (!found) return { ok: false, error: '合集不存在' }
  found.name = clean
  found.updatedAt = now()
  save(storage, list)
  return { ok: true, collection: found }
}

export function addGameToCollection(id, game, storage = globalThis.localStorage, now = Date.now) {
  if (!game?.file) return { ok: false, error: '没有可加入的游戏' }
  const list = read(storage)
  const found = list.find((item) => item.id === id)
  if (!found) return { ok: false, error: '合集不存在' }
  const key = keyOf(game)
  if (!found.games.some((item) => keyOf(item) === key)) found.games.push(snapshot(game))
  found.games = found.games.slice(0, MAX_GAMES)
  found.updatedAt = now()
  save(storage, list)
  return { ok: true, collection: found }
}

export function removeGameFromCollection(id, game, storage = globalThis.localStorage, now = Date.now) {
  const list = read(storage)
  const found = list.find((item) => item.id === id)
  if (!found) return { ok: false, error: '合集不存在' }
  const key = keyOf(game)
  found.games = found.games.filter((item) => keyOf(item) !== key)
  found.updatedAt = now()
  save(storage, list)
  return { ok: true, collection: found }
}

export function deleteCollection(id, storage = globalThis.localStorage) {
  save(storage, read(storage).filter((item) => item.id !== id))
}

export function collectionAsGame(item) {
  return { kind: item.kind, file: item.file, name: item.name, vendor: item.vendor, size: item.size, local: !!item.local, src: item.src || '', iconUrl: null }
}