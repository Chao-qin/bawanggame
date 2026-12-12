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

/** A local SWF is loaded from a blob: URL, whose Ruffle keys do not start with the page host; its record id is in the
 *  key's path instead. A catalog SWF's key carries its file name. Both spellings, encoded and decoded, count. */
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

export async function listFlashSaves(gameId) {
  const rows = await run('readonly', (store) => store.index('game').getAll(gameId))
  return (rows || []).filter((slot) => slot && slot.format === FLASH_SAVE_FORMAT).sort((a, b) => b.at - a.at)
}

export async function saveFlashSaves(gameId, name, { storage = globalThis.localStorage, location = globalThis.location, scope = '' } = {}) {
  const entries = readSaveArea(storage, location, scope)
  if (!Object.keys(entries).length) throw new Error('这个游戏还没有写入存档数据，先玩到游戏内存档后再试')
  const size = savedSize(entries)
  if (size > MAX_SLOT_BYTES) throw new Error('游戏存档过大，无法保存')
  const slots = await listFlashSaves(gameId)
  const taken = new Set(slots.map((slot) => slot.name))
  const base = String(name || '').trim().slice(0, 40) || '存档'
  let chosen = base
  for (let index = 2; taken.has(chosen) && index < 1000; index += 1) chosen = `${base} (${index})`
  const slot = {
    format: FLASH_SAVE_FORMAT,
    version: 1,
    key: `${gameId}\n${chosen}`,
    game: gameId,
    name: chosen,
    at: Date.now(),
    size,
    entries,
  }
  await run('readwrite', (store) => store.put(slot))
  return slot
}

export async function restoreFlashSaves(key, { storage = globalThis.localStorage, location = globalThis.location, scope = '' } = {}) {
  const slot = await run('readonly', (store) => store.get(key))
  if (!slot || slot.format !== FLASH_SAVE_FORMAT) throw new Error('存档不存在')
  if (!writeSaveArea(storage, location, slot.entries, scope)) throw new Error('本机存储不可用')
  return slot
}

export async function removeFlashSaves(key) {
  return run('readwrite', (store) => store.delete(key))
}

export function flashSaveStamp(at) {
  const date = new Date(at)
  const two = (value) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`
}
