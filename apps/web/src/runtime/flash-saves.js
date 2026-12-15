// Emulator-level save slots for Flash games: a slot is a copy of the game's Ruffle save area. Ruffle keeps SharedObjects
// in localStorage under keys that start with the page's hostname and carry the SWF's path
// (`<host>/<swf path>/<object name>`); the player's own save manager lists the same keys. Slots live in their own
// IndexedDB database, so an overwritten or cleared save area does not take them.
export const FLASH_SAVE_FORMAT = 'xiaochao-flash-saves'
const DB_NAME = 'xiaochao.flash-saves'
const STORE_NAME = 'slots'
const MAX_SLOT_BYTES = 4 * 1024 * 1024
let databasePromise

function database() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('本机存储不可用'))
  if (databasePromise) return databasePromise
  const opening = new Promise((resolve, reject) => {
    let request
    try {
      request = indexedDB.open(DB_NAME, 1)
    } catch (error) {
      reject(error)
      return
    }
    request.onupgradeneeded = () => {
      const store = request.result.objectStoreNames.contains(STORE_NAME)
        ? request.transaction.objectStore(STORE_NAME)
        : request.result.createObjectStore(STORE_NAME, { keyPath: 'key' })
      if (!store.indexNames.contains('game')) store.createIndex('game', 'game')
    }
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => {
        db.close()
        if (databasePromise === opening) databasePromise = undefined
      }
      resolve(db)
    }
    request.onerror = () => reject(request.error || new Error('无法打开本机存档'))
    request.onblocked = () => reject(new Error('本机存档正被其他页面占用'))
  })
  databasePromise = opening
  opening.catch(() => { if (databasePromise === opening) databasePromise = undefined })
  return opening
}

function run(mode, operation) {
  return database().then((db) => new Promise((resolve, reject) => {
    let request
    try {
      const tx = db.transaction(STORE_NAME, mode)
      request = operation(tx.objectStore(STORE_NAME))
      tx.oncomplete = () => resolve(request?.result)
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('本机存档操作失败'))
    } catch (error) {
      reject(error)
    }
  }))
}

const hostOf = (location) => String(location?.hostname || '').trim()

/** The virtual SWF name a downloaded game plays as. Ruffle keys its own SharedObjects by the movie URL; a blob: URL
 *  carries a fresh random id on every launch, so the game would look for its saves in a new, empty area each time.
 *  `load_data` derives the movie URL from the page and this name instead, which is stable for the record. */
export function localFlashName(id) {
  const cleaned = String(id ?? '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[._-]+|[._-]+$/g, '').slice(0, 80)
  return `local-flash-${cleaned || 'game'}.swf`
}

/** The path segment Ruffle uses in a game's save keys: the SWF file name for a catalog game, the virtual name for a
 *  downloaded one (see `localFlashName`). */
export function flashSaveScope(game) {
  const file = String(game?.file ?? '')
  return game?.local ? localFlashName(file) : file
}

/** A downloaded game plays from data, so its save keys start with the page host like a catalog game's. The old
 *  blob: movie URL wrote keys shaped `/http://host:port/<random uuid>/<name>`; every one of those ids is gone, so the
 *  keys are unreachable and only take up this origin's localStorage quota. Drops them when a downloaded game starts. */
export function clearBlobSaveArea(storage = globalThis.localStorage, location = globalThis.location) {
  const origin = String(location?.origin || '')
  if (!origin || !storage) return 0
  const prefix = `/${origin}/`
  const uuidPath = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\//i
  let removed = 0
  try {
    for (const key of Object.keys(storage)) {
      if (key.startsWith(prefix) && uuidPath.test(key.slice(prefix.length))) {
        storage.removeItem(key)
        removed += 1
      }
    }
  } catch {}
  return removed
}

/** A game's Ruffle save keys carry its SWF path segment: the catalog file name or a downloaded game's virtual name.
 *  Both the encoded and the decoded spelling count. */
function scopesOf(scope) {
  const raw = String(scope || '')
  const values = new Set([raw])
  try { values.add(encodeURIComponent(raw)) } catch {}
  try { values.add(decodeURIComponent(raw)) } catch {}
  return [...values].filter(Boolean)
}

/** Whether the key is one game's Ruffle save: this page's host, and the game's SWF file name as a whole path segment
 *  (a substring would let game.swf capture my-game.swf). */
function inArea(key, host, scope) {
  if (!key.startsWith(`${host}/`)) return false
  if (!scope) return true
  const segments = key.split('/')
  return scopesOf(scope).some((part) => segments.includes(part))
}

/** The game's Ruffle save area: every localStorage key the player would list for this page's host (and SWF). */
export function readSaveArea(storage, location, scope = '') {
  const host = hostOf(location)
  if (!host) return {}
  const entries = {}
  let keys = []
  try {
    keys = Object.keys(storage)
  } catch {
    return entries
  }
  for (const key of keys) {
    if (!inArea(key, host, scope)) continue
    try {
      const value = storage.getItem(key)
      if (value != null) entries[key] = value
    } catch {}
  }
  return entries
}

/** Replaces the game's save area: what the slot has is written, what it does not have is removed. */
export function writeSaveArea(storage, location, entries, scope = '') {
  const host = hostOf(location)
  if (!host) return false
  try {
    for (const key of Object.keys(storage)) {
      if (inArea(key, host, scope) && !Object.hasOwn(entries || {}, key)) storage.removeItem(key)
    }
    for (const [key, value] of Object.entries(entries || {})) {
      if (inArea(key, host, scope) && typeof value === 'string') storage.setItem(key, value)
    }
    return true
  } catch {
    return false
  }
}

export function savedSize(entries) {
  return Object.entries(entries || {}).reduce((total, [key, value]) => total + key.length + String(value).length, 0)
}

/** Strips this page's host so a slot can move to another device; keys from another host are kept as they are. */
export function relativeEntries(entries, location = globalThis.location) {
  const host = hostOf(location)
  const prefix = host ? `${host}/` : ''
  const out = {}
  for (const [key, value] of Object.entries(entries || {})) {
    if (typeof value !== 'string') continue
    out[key.startsWith(prefix) ? key.slice(prefix.length) : key] = value
  }
  return out
}

/** Puts a portable slot back under this page's host. */
export function hostEntries(entries, location = globalThis.location) {
  const host = hostOf(location)
  const prefix = host ? `${host}/` : ''
  const out = {}
  for (const [key, value] of Object.entries(entries || {})) {
    if (typeof value !== 'string') continue
    out[key.startsWith(`${host}/`) ? key : `${prefix}${key}`] = value
  }
  return out
}

export async function listFlashSaves(gameId) {
  const rows = await run('readonly', (store) => store.index('game').getAll(gameId))
  return (rows || []).filter((slot) => slot && slot.format === FLASH_SAVE_FORMAT).sort((a, b) => b.at - a.at)
}

/** Every Flash slot in this origin, for the save centre. */
export async function listAllFlashSaves() {
  const rows = await run('readonly', (store) => store.getAll())
  return (rows || []).filter((slot) => slot && slot.format === FLASH_SAVE_FORMAT).sort((a, b) => b.at - a.at)
}

export async function saveFlashSaves(gameId, name, { storage = globalThis.localStorage, location = globalThis.location, scope = '' } = {}) {
  const entries = readSaveArea(storage, location, scope)
  if (!Object.keys(entries).length) throw new Error('这个游戏还没有写入存档数据，先玩到游戏内存档后再试')
  const size = savedSize(entries)
  if (size > MAX_SLOT_BYTES) throw new Error('游戏存档过大，无法保存')
  const slot = await makeSlot(gameId, name, entries, size)
  await run('readwrite', (store) => store.put(slot))
  return slot
}

async function makeSlot(gameId, name, entries, size = savedSize(entries), { replace = false, at = Date.now() } = {}) {
  const slots = await listFlashSaves(gameId)
  const taken = new Set(slots.map((slot) => slot.name))
  const base = String(name || '').trim().slice(0, 40) || '存档'
  let chosen = base
  if (!replace) {
    for (let index = 2; taken.has(chosen) && index < 1000; index += 1) chosen = `${base} (${index})`
  }
  return {
    format: FLASH_SAVE_FORMAT,
    version: 1,
    key: `${gameId}\n${chosen}`,
    game: gameId,
    name: chosen,
    at,
    size,
    entries,
  }
}

/** A slot as a portable record: the host prefix is stripped, so another device's host can put it back. */
export async function exportFlashSlot(key, { location = globalThis.location } = {}) {
  const slot = await run('readonly', (store) => store.get(key))
  if (!slot || slot.format !== FLASH_SAVE_FORMAT) throw new Error('存档不存在')
  return {
    format: FLASH_SAVE_FORMAT,
    version: 1,
    game: slot.game,
    name: slot.name,
    at: slot.at,
    entries: relativeEntries(slot.entries, location),
  }
}

/** Puts a portable slot back under this page's host. It creates a slot, it does not overwrite the live save area. */
export async function importFlashSlot(payload, { gameId, location = globalThis.location, name, replace = false } = {}) {
  if (!payload || payload.format !== FLASH_SAVE_FORMAT || !payload.entries || typeof payload.entries !== 'object') {
    throw new Error('不是 Flash 存档')
  }
  if (!gameId) throw new Error('缺少游戏标识')
  const entries = hostEntries(payload.entries, location)
  const scope = flashScopeOfSlot(entries, location)
  const file = String(gameId).replace(/^flash:/, '')
  if (scope && scope !== file && scope !== localFlashName(file)) throw new Error('存档与游戏不匹配')
  const size = savedSize(entries)
  if (!Object.keys(entries).length) throw new Error('存档没有数据')
  if (size > MAX_SLOT_BYTES) throw new Error('游戏存档过大，无法导入')
  const slot = await makeSlot(gameId, name || payload.name, entries, size, { replace, at: payload.at || Date.now() })
  await run('readwrite', (store) => store.put(slot))
  return slot
}

export async function copyFlashSlot(key, name) {
  const slot = await run('readonly', (store) => store.get(key))
  if (!slot || slot.format !== FLASH_SAVE_FORMAT) throw new Error('存档不存在')
  const copy = await makeSlot(slot.game, name || slot.name, { ...slot.entries })
  await run('readwrite', (store) => store.put(copy))
  return copy
}

/** The SWF segment inside a slot's keys: restoring must replace one game, never the whole host's save area. */
export function flashScopeOfSlot(entries, location = globalThis.location) {
  const host = hostOf(location)
  if (!host) return ''
  for (const key of Object.keys(entries || {})) {
    if (!key.startsWith(`${host}/`)) continue
    const match = key.split('/').find((part) => /\.swf$/i.test(part))
    if (match) return match
  }
  return ''
}

export async function restoreFlashSaves(key, { storage = globalThis.localStorage, location = globalThis.location, scope = '' } = {}) {
  const slot = await run('readonly', (store) => store.get(key))
  if (!slot || slot.format !== FLASH_SAVE_FORMAT) throw new Error('存档不存在')
  // An empty scope means "every key on this host", which would delete every other Flash game's saves.
  const own = scope || flashScopeOfSlot(slot.entries, location)
  if (!own) throw new Error('无法确定这个存档的游戏范围')
  if (!writeSaveArea(storage, location, slot.entries, own)) throw new Error('本机存储不可用')
  return slot
}

export async function removeFlashSaves(key) {
  return run('readwrite', (store) => store.delete(key))
}

/** The local record is leaving this device: drop the game's own Ruffle save area and its emulator slots too. */
export async function removeGameFlashSaves(game, { storage = globalThis.localStorage, location = globalThis.location } = {}) {
  const cleared = writeSaveArea(storage, location, {}, flashSaveScope(game))
  const slots = await listFlashSaves(`flash:${game.file}`)
  await Promise.all(slots.map((slot) => removeFlashSaves(slot.key)))
  return cleared
}

export function flashSaveStamp(at) {
  const date = new Date(at)
  const two = (value) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`
}
