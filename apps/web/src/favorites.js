// Favourites ("想玩"): local bookmarks of games, keyed by platform and file so a local copy and a catalogue entry
// with the same name stay separate.
export const FAVORITES_KEY = 'xiaochao.favorites.v1'
export const MAX_FAVORITES = 200

export function favoriteKey(game) {
  return `${game?.kind || ''}:${game?.local ? 'local' : 'server'}:${game?.file || ''}`
}

function read(storage) {
  try {
    const value = JSON.parse(storage?.getItem(FAVORITES_KEY) || '[]')
    return Array.isArray(value) ? value.filter((item) => item && typeof item.kind === 'string' && typeof item.file === 'string') : []
  } catch { return [] }
}

function save(storage, list) {
  try { storage?.setItem(FAVORITES_KEY, JSON.stringify(list.slice(0, MAX_FAVORITES))) } catch {}
}

export function listFavorites(storage = globalThis.localStorage) {
  return read(storage).slice().sort((a, b) => Number(b.addedAt || 0) - Number(a.addedAt || 0))
}

export function isFavorite(game, storage = globalThis.localStorage) {
  const key = favoriteKey(game)
  return read(storage).some((item) => favoriteKey(item) === key)
}

/** Adds or removes one game; returns whether it is a favourite afterwards. */
export function toggleFavorite(game, storage = globalThis.localStorage, now = Date.now) {
  const key = favoriteKey(game)
  if (!key || !game?.file) return false
  const list = read(storage)
  const index = list.findIndex((item) => favoriteKey(item) === key)
  if (index >= 0) {
    list.splice(index, 1)
    save(storage, list)
    return false
  }
  list.unshift({
    kind: game.kind,
    file: game.file,
    name: game.name || game.file,
    vendor: game.vendor || '',
    size: Number(game.size) || 0,
    local: !!game.local,
    src: typeof game.src === 'string' ? game.src : '',
    addedAt: now(),
  })
  save(storage, list)
  return true
}

export function removeFavorite(game, storage = globalThis.localStorage) {
  const key = favoriteKey(game)
  save(storage, read(storage).filter((item) => favoriteKey(item) !== key))
}

/** What the favourites page needs to open a game again is already stored; this restores the shape the player uses. */
export function favoriteAsGame(item) {
  return {
    kind: item.kind, file: item.file, name: item.name, vendor: item.vendor,
    size: item.size, local: !!item.local, src: item.src || '', iconUrl: null,
  }
}