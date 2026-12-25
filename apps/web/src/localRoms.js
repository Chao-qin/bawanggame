// Locally kept classic console ROMs: browser-imported files and Homebrew Hub store downloads. The bytes live in this
// origin's IndexedDB, so the library and the runner work offline; the emulator never needs a server copy.
import { randomId, sha256Blob } from './localFlash.js'
import { requestPersistentStorage } from './storage-persistence.js'

export const MAX_ROM_BYTES = 32 * 1024 * 1024
export const ROM_ACCEPT = '.nes,.gb,.gbc,.gba'
const DB_NAME = 'rom-local'
const DB_VERSION = 1
const STORE_NAME = 'roms'

const SYSTEMS = new Set(['nes', 'gb', 'gbc', 'gba'])
const SOURCES = new Set(['file', 'homebrew'])
let databasePromise

function romError(code, message, cause) {
  const error = new Error(message, { cause })
  error.code = code
  return error
}

export function romSystemForFile(filename) {
  const match = /\.([A-Za-z0-9]+)$/.exec(String(filename || ''))
  const extension = match ? match[1].toLowerCase() : ''
  if (extension === 'nes') return 'nes'
  if (extension === 'gb') return 'gb'
  if (extension === 'gbc') return 'gbc'
  if (extension === 'gba') return 'gba'
  return null
}

export function romCoreForSystem(system) {
  return system === 'nes' ? 'fceumm' : 'mgba'
}

export function romDisplayName(filename) {
  return String(filename || 'game').replace(/^.*[\\/]/, '').replace(/\.(nes|gb|gbc|gba)$/i, '') || 'game'
}

function headerSize(system) {
  if (system === 'nes') return 4
  if (system === 'gba') return 12
  return 0x108
}

function validHeader(bytes, system) {
  if (system === 'nes') return bytes.length >= 4 && bytes[0] === 0x4e && bytes[1] === 0x45 && bytes[2] === 0x53 && bytes[3] === 0x1a
  if (system === 'gba') return bytes.length >= 12 && bytes[4] === 0x24 && bytes[5] === 0xff && bytes[6] === 0xae && bytes[7] === 0x51
  return bytes.length >= 0x108 && bytes[0x104] === 0xce && bytes[0x105] === 0xed && bytes[0x106] === 0x66 && bytes[0x107] === 0x66
}

/** Validates extension, size and cartridge header; returns the platform the bytes belong to. */
export async function validateRom(blob, filename) {
  if (!(blob instanceof Blob)) throw romError('invalid_file', '请选择 ROM 文件')
  const name = String(filename || 'game')
  const system = romSystemForFile(name)
  if (!system) throw romError('unsupported_file', '仅支持 .nes、.gb、.gbc、.gba 文件')
  if (!blob.size) throw romError('invalid_file', 'ROM 文件为空')
  if (blob.size > MAX_ROM_BYTES) throw romError('too_large', 'ROM 文件不能超过 32 MiB')
  const header = new Uint8Array(await blob.slice(0, headerSize(system)).arrayBuffer())
  if (!validHeader(header, system)) throw romError('invalid_rom', '文件不是有效的 NES、GB、GBC 或 GBA ROM')
  return { system, core: romCoreForSystem(system) }
}

function database() {
  if (typeof indexedDB === 'undefined') return Promise.reject(romError('storage_unavailable', '本机存储不可用'))
  if (databasePromise) return databasePromise
  let openPromise
  const promise = new Promise((resolve, reject) => {
    let request
    const failOpen = (error) => {
      if (databasePromise === openPromise) databasePromise = undefined
      reject(error)
    }
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION)
    } catch (_) {
      failOpen(romError('storage_unavailable', '无法打开本机 ROM 存储'))
      return
    }
    request.onupgradeneeded = () => {
      const store = request.result.objectStoreNames.contains(STORE_NAME)
        ? request.result.transaction.objectStore(STORE_NAME)
        : request.result.createObjectStore(STORE_NAME, { keyPath: 'id' })
      if (!store.indexNames.contains('dedupeKey')) store.createIndex('dedupeKey', 'dedupeKey', { unique: true })
    }
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => {
        db.close()
        if (databasePromise === openPromise) databasePromise = undefined
      }
      resolve(db)
    }
    request.onerror = () => failOpen(romError('storage_unavailable', '无法打开本机 ROM 存储'))
    request.onblocked = () => failOpen(romError('storage_blocked', '本机 ROM 存储正被其他页面占用'))
  })
  openPromise = promise
  databasePromise = promise
  promise.catch(() => {
    if (databasePromise === promise) databasePromise = undefined
  })
  return databasePromise
}

function transaction(mode, operation) {
  return database().then((db) => new Promise((resolve, reject) => {
    let value
    let settled = false
    const tx = db.transaction(STORE_NAME, mode)
    try {
      value = Promise.resolve(operation(tx.objectStore(STORE_NAME)))
      value.catch(() => {})
    } catch (error) {
      reject(error)
      return
    }
    tx.oncomplete = () => {
      if (!settled) {
        settled = true
        resolve(value)
      }
    }
    tx.onerror = tx.onabort = () => {
      if (settled) return
      settled = true
      const cause = tx.error
      if (cause?.name === 'QuotaExceededError') reject(romError('quota_exceeded', '本机存储空间不足'))
      else reject(romError('storage_error', '本机 ROM 存储失败', cause))
    }
  }))
}

function requestValue(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(romError('storage_error', '读取本机 ROM 存储失败', request.error))
  })
}

function normalizeText(value, fallback = '', max = 200) {
  return String(value ?? '').trim().slice(0, max) || fallback
}

function validRecord(record) {
  return record && typeof record.id === 'string' && typeof record.dedupeKey === 'string' &&
    typeof record.name === 'string' && record.name && typeof record.filename === 'string' &&
    typeof record.system === 'string' && SYSTEMS.has(record.system) &&
    typeof record.core === 'string' && record.data instanceof Blob &&
    Number.isFinite(record.size) && record.size === record.data.size &&
    SOURCES.has(record.source)
}

export async function list() {
  const rows = await transaction('readonly', (store) => requestValue(store.getAll()))
  const records = rows.filter(validRecord).sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0))
  return { records, skipped: rows.length - records.length }
}

export async function get(id) {
  const record = await transaction('readonly', (store) => requestValue(store.get(String(id))))
  if (!validRecord(record)) throw romError('missing_record', '本机 ROM 不存在或已损坏')
  return record
}

export async function has(dedupeKey) {
  const key = await transaction('readonly', (store) => requestValue(store.index('dedupeKey').getKey(dedupeKey)))
  return key !== undefined
}

export async function add({ name, filename, developer = '', description = '', license = '', source, sourceUrl = '', slug = '', storeFile = '', coverUrl = '', blob, dedupeKey, sha256 }) {
  const cleanFilename = normalizeText(filename, '', 160)
  const system = romSystemForFile(cleanFilename)
  if (!system) throw romError('unsupported_file', '仅支持 .nes、.gb、.gbc、.gba 文件')
  await validateRom(blob, cleanFilename)
  if (!SOURCES.has(source)) throw romError('invalid_source', '请选择游戏来源')
  const key = String(dedupeKey || '')
  if (!key) throw romError('invalid_source', '缺少游戏来源标识')
  const cleanName = normalizeText(name, romDisplayName(cleanFilename), 120)
  const digest = sha256 || await sha256Blob(blob)
  const now = Date.now()
  const record = await transaction('readwrite', (store) => {
    const existingRequest = store.index('dedupeKey').get(key)
    const result = new Promise((resolve, reject) => {
      existingRequest.onsuccess = () => {
        if (existingRequest.result) {
          resolve(null)
          return
        }
        const value = {
          id: randomId(),
          dedupeKey: key,
          sha256: digest,
          source,
          sourceUrl: String(sourceUrl || '').slice(0, 400),
          slug: normalizeText(slug, '', 120),
          storeFile: normalizeText(storeFile, '', 200),
          coverUrl: normalizeText(coverUrl, '', 400),
          name: cleanName,
          filename: cleanFilename,
          developer: normalizeText(developer, '', 80),
          description: normalizeText(description, '', 600),
          license: normalizeText(license, '', 120),
          system,
          core: romCoreForSystem(system),
          data: blob,
          size: blob.size,
          addedAt: now,
          updatedAt: now,
        }
        const request = store.add(value)
        request.onsuccess = () => resolve(value)
        request.onerror = () => reject(romError('storage_error', '保存本机 ROM 失败', request.error))
      }
      existingRequest.onerror = () => reject(romError('storage_error', '读取本机 ROM 失败', existingRequest.error))
    })
    return result
  })
  if (!record) throw romError('already_exists', '该游戏已安装过')
  requestPersistentStorage()
  return record
}

export async function addFromFile(file, metadata = {}) {
  const filename = normalizeText(file?.name || metadata.filename, '', 160)
  if (!filename) throw romError('invalid_file', '请选择 ROM 文件')
  const { system } = await validateRom(file, filename)
  const sha256 = await sha256Blob(file)
  const dedupeKey = `sha256:${sha256}`
  if (await has(dedupeKey)) throw romError('already_exists', '该游戏已安装过')
  const record = await add({
    ...metadata,
    name: metadata.name || romDisplayName(filename),
    filename,
    source: 'file',
    sourceUrl: '',
    blob: file,
    dedupeKey,
    sha256,
  })
  return { ...record, system }
}

/** A ROM downloaded from the Homebrew Hub store channel. The store key keeps the card's installed state stable. */
export async function addFromHomebrew(info, blob) {
  const filename = normalizeText(info?.file, '', 160)
  if (!filename) throw romError('invalid_file', '下载内容缺少 ROM 文件名')
  const slug = normalizeText(info?.slug, '', 120)
  if (!slug) throw romError('invalid_source', '下载内容缺少游戏标识')
  const dedupeKey = `homebrew:${slug}:${filename}`
  if (await has(dedupeKey)) throw romError('already_exists', '该游戏已安装过')
  return add({
    name: info.name || romDisplayName(filename),
    filename: filename.split('/').pop() || filename,
    developer: info.developer || '',
    description: info.description || '',
    license: info.license || '',
    source: 'homebrew',
    sourceUrl: info.sourceUrl || '',
    slug,
    storeFile: filename,
    coverUrl: info.coverUrl || '',
    blob,
    dedupeKey,
  })
}

export async function remove(id) {
  return transaction('readwrite', (store) => requestValue(store.delete(String(id))))
}

/** The playable game view of a stored record for the library and router. */
export function gameFromRecord(record) {
  return {
    kind: 'libretro',
    file: record.id,
    name: record.name,
    vendor: record.developer || '',
    desc: record.description || '',
    size: record.size,
    iconUrl: record.coverUrl || null,
    local: true,
    system: record.system,
    core: record.core,
    sourceUrl: record.sourceUrl || '',
    sourceId: record.slug || '',
    slug: record.slug || '',
    storeFile: record.storeFile || '',
    dedupeKey: record.dedupeKey || '',
    license: record.license || '',
  }
}

export function saveKeyForRecord(record) {
  return `local:${record.id}`
}
