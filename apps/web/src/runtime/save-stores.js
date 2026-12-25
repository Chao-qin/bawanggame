import { base64ToBytes, bytesToBase64 } from '../save-package.js'
import { saveRow } from '../save-catalog.js'

// Direct readers for the two classic runtimes. They keep their own IndexedDB databases (j2me/saves.js and
// mrp-runtime.js); the save centre must list and export slots even when no game is open, so it opens the same stores
// instead of inventing a second database. Writes only happen for import/copy; a restore is staged through the
// runtime's existing pending key and applied on the next game start.
const DATABASES = {
  j2me: { name: 'xiaochao.saves', format: 'xiaochao-j2me-saves', pending: 'j2me.saves.pending.' },
  mrp: { name: 'xiaochao.mrp-saves', format: 'xiaochao-mrp-saves', pending: 'mrp.saves.pending.' },
}

const opened = new Map()

function config(platform) {
  const value = DATABASES[platform]
  if (!value) throw new Error(`没有 ${platform} 的本机存档库`)
  return value
}

function openDatabase(platform) {
  if (opened.has(platform)) return opened.get(platform)
  const { name } = config(platform)
  const opening = new Promise((resolve, reject) => {
    let request
    try {
      request = indexedDB.open(name, 1)
    } catch (error) {
      reject(error)
      return
    }
    request.onupgradeneeded = () => {
      const store = request.result.objectStoreNames.contains('slots')
        ? request.transaction.objectStore('slots')
        : request.result.createObjectStore('slots', { keyPath: 'key' })
      if (!store.indexNames.contains('game')) store.createIndex('game', 'game')
    }
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => {
        db.close()
        if (opened.get(platform) === opening) opened.delete(platform)
      }
      resolve(db)
    }
    request.onerror = () => reject(request.error || new Error('无法打开本机存档'))
    request.onblocked = () => reject(new Error('本机存档正被其他页面占用'))
  })
  opened.set(platform, opening)
  opening.catch(() => { if (opened.get(platform) === opening) opened.delete(platform) })
  return opening
}

function run(platform, mode, operation) {
  return openDatabase(platform).then((db) => new Promise((resolve, reject) => {
    let request
    try {
      const tx = db.transaction('slots', mode)
      request = operation(tx.objectStore('slots'))
      tx.oncomplete = () => resolve(request?.result)
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('本机存档操作失败'))
    } catch (error) {
      reject(error)
    }
  }))
}

async function fileBytes(file) {
  const data = file?.data
  if (data instanceof Blob) return new Uint8Array(await data.arrayBuffer())
  if (data instanceof Uint8Array) return data
  if (Array.isArray(data)) return new Uint8Array(data)
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  return new Uint8Array()
}

/** Converts one runtime slot to the portable file list (base64) the package builder expects. */
export async function portableFiles(platform, slot) {
  config(platform)
  const files = []
  for (const file of slot?.files || []) {
    const bytes = await fileBytes(file)
    files.push({ path: String(file.path || ''), data: bytesToBase64(bytes), encoding: 'binary' })
  }
  return files.filter((file) => file.path)
}

function slotSize(slot) {
  return (slot?.files || []).reduce((total, file) => {
    const size = file?.data?.size ?? file?.data?.length ?? file?.data?.byteLength ?? 0
    return total + (Number(size) || 0)
  }, 0)
}

export async function listIndexedSlots(platform) {
  const { format } = config(platform)
  const slots = await run(platform, 'readonly', (store) => store.getAll())
  return (slots || []).filter((slot) => slot && Array.isArray(slot.files) && slot.files.length).sort((a, b) => b.at - a.at)
    .map((slot) => ({ ...slot, format: slot.format || format, size: slot.size || slotSize(slot) }))
}

export async function readIndexedSlot(platform, key) {
  const slot = await run(platform, 'readonly', (store) => store.get(key))
  return slot && Array.isArray(slot.files) ? slot : null
}

export async function removeIndexedSlot(platform, key) {
  return run(platform, 'readwrite', (store) => store.delete(key))
}

export async function putIndexedSlot(platform, slot) {
  return run(platform, 'readwrite', (store) => store.put(slot))
}

export function chooseSaveName(taken, requested, fallback = '存档') {
  const base = String(requested || '').trim().slice(0, 40) || fallback
  const names = new Set((taken || []).map((name) => String(name)))
  let chosen = base
  for (let index = 2; names.has(chosen) && index < 1000; index += 1) chosen = `${base} (${index})`
  return chosen
}

/** J2ME parses its pending restore as JSON; MRP reads the id as a raw string. */
export function pendingRestoreValue(platform, id) {
  return platform === 'j2me' ? JSON.stringify(id) : id
}

export function createIndexedAdapter(platform, { localStorage: storage = globalThis.localStorage } = {}) {
  const { format, pending } = config(platform)
  const capabilities = ['list', 'remove', 'restore', 'export', 'import', 'copy', 'auto']
  return {
    platform,
    capabilities,
    async list(gameKey) {
      const slots = await listIndexedSlots(platform)
      return slots
        .filter((slot) => !gameKey || slot.game === gameKey)
        .map((slot) => saveRow({
          platform, id: slot.key, gameKey: slot.game, gameName: slot.gameName || slot.game,
          slot: slot.name, kind: slot.auto ? 'auto' : 'manual', at: slot.at,
          bytes: slot.size || 0, format, formatVersion: 1, fileCount: slot.files.length, capabilities,
        }))
    },
    async exportSlot(id, { gameKey } = {}) {
      const slot = await readIndexedSlot(platform, id)
      if (!slot) throw new Error('存档不存在')
      return {
        platform, gameKey: slot.game || gameKey, gameName: slot.game || gameKey, slot: slot.name,
        kind: slot.auto ? 'auto' : 'manual', at: slot.at, format, formatVersion: 1,
        files: await portableFiles(platform, slot),
      }
    },
    async importSlot(payload, { name, replace = false } = {}) {
      if (!payload?.gameKey) throw new Error('存档缺少游戏标识')
      const slots = await listIndexedSlots(platform)
      const sameGame = slots.filter((slot) => slot.game === payload.gameKey)
      const chosen = replace
        ? (String(name || payload.slot || '').trim().slice(0, 200) || '导入存档')
        : chooseSaveName(sameGame.map((slot) => slot.name), name || payload.slot)
      const files = (payload.files || []).filter((file) => {
        // An imported package cannot name a path that escapes the game's tree.
        return typeof file?.path === 'string' && file.path && file.path.split('/').indexOf('..') < 0
      }).map((file) => {
        const bytes = base64ToBytes(file.data)
        // J2ME stores Blobs; MRP stores byte arrays.
        return { path: file.path, data: platform === 'j2me' ? new Blob([bytes]) : bytes }
      })
      if (!files.length) throw new Error('存档没有数据')
      const slot = {
        key: `${payload.gameKey}\n${chosen}`,
        game: payload.gameKey,
        gameName: payload.gameName || payload.gameKey,
        name: chosen,
        auto: false,
        at: payload.at || Date.now(),
        files,
      }
      if (platform === 'mrp') slot.size = files.reduce((total, file) => total + file.data.length, 0)
      await putIndexedSlot(platform, slot)
      return chosen
    },
    async remove(id) { return removeIndexedSlot(platform, id) },
    async restore(id) {
      const slot = await readIndexedSlot(platform, id)
      if (!slot) throw new Error('存档不存在')
      try {
        // The runtime chooses the encoding: J2ME parses its pending key as JSON, MRP reads the id as a raw string.
        storage.setItem(`${pending}${slot.game}`, pendingRestoreValue(platform, id))
      } catch {
        throw new Error('本机存储不可用')
      }
      return { pending: `${pending}${slot.game}` }
    },
    async copy(id, name) {
      const slot = await readIndexedSlot(platform, id)
      if (!slot) throw new Error('存档不存在')
      const slots = await listIndexedSlots(platform)
      const sameGame = slots.filter((item) => item.game === slot.game)
      const chosen = chooseSaveName(sameGame.map((item) => item.name), name || `${slot.name} 副本`)
      const copy = { ...slot, key: `${slot.game}\n${chosen}`, name: chosen, auto: false, at: Date.now() }
      await putIndexedSlot(platform, copy)
      return chosen
    },
  }
}

export const createJ2meIndexedAdapter = (options) => createIndexedAdapter('j2me', options)
export const createMrpIndexedAdapter = (options) => createIndexedAdapter('mrp', options)