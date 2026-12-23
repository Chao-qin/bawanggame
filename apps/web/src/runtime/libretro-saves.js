import { LIBRETRO_AT_PREFIX, LIBRETRO_NAME_PREFIX, LIBRETRO_SRAM_PREFIX, LIBRETRO_STATE_PREFIX } from '../libretro.js'

export const LIBRETRO_FORMAT = 'xiaochao-libretro-saves'
const ARCHIVE_PREFIX = 'xiaochao.libretro.archive.'
const store = () => { try { return globalThis.localStorage } catch { return null } }
const prefixOf = (key) => key.startsWith(LIBRETRO_STATE_PREFIX) ? LIBRETRO_STATE_PREFIX : key.startsWith(LIBRETRO_SRAM_PREFIX) ? LIBRETRO_SRAM_PREFIX : null
const fileOf = (key) => key.slice(prefixOf(key).length)

/** Battery saves the browser libretro runner has written, one file per ROM. */
export function listLibretroSaves(storage = store()) {
  if (!storage) return []
  const rows = []
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index)
    if (!key) continue
    if (key.startsWith(ARCHIVE_PREFIX)) {
      try {
        const archive = JSON.parse(storage.getItem(key))
        if (archive.file && archive.value) rows.push({ key, file: archive.file, value: archive.value, name: '即时存档备份', at: archive.at || 0, bytes: Math.floor(archive.value.length * 0.75) })
      } catch {}
      continue
    }
    if (!prefixOf(key)) continue
    const value = storage.getItem(key)
    if (!value) continue
    const file = fileOf(key)
    rows.push({ key, file, value, name: prefixOf(key) === LIBRETRO_STATE_PREFIX ? '即时存档' : '电池存档', at: Number(storage.getItem(`${LIBRETRO_AT_PREFIX}${prefixOf(key) === LIBRETRO_STATE_PREFIX ? 'state.' : 'sram.'}${file}`) || storage.getItem(`${LIBRETRO_AT_PREFIX}${file}`)) || 0, bytes: Math.max(0, Math.floor(value.length * 0.75)) })
  }
  return rows
}

export function removeLibretroSave(key, storage = store()) {
  if (!storage) return false
  if (key?.startsWith(ARCHIVE_PREFIX)) { storage.removeItem(key); return true }
  if (!prefixOf(key)) return false
  const file = fileOf(key)
  storage.removeItem(key)
  if (prefixOf(key) === LIBRETRO_STATE_PREFIX) storage.removeItem(`${LIBRETRO_AT_PREFIX}prefer-sram.${file}`)
  storage.removeItem(`${LIBRETRO_AT_PREFIX}${prefixOf(key) === LIBRETRO_STATE_PREFIX ? 'state.' : 'sram.'}${file}`)
  if (!storage.getItem(`${LIBRETRO_STATE_PREFIX}${file}`) && !storage.getItem(`${LIBRETRO_SRAM_PREFIX}${file}`)) storage.removeItem(`${LIBRETRO_AT_PREFIX}${file}`)
  return true
}

export function libretroDisplayName(file, storage = store()) {
  const saved = storage?.getItem?.(`${LIBRETRO_NAME_PREFIX}${file}`)
  if (saved) return saved
  if (String(file || '').startsWith('local:')) return '本机卡带'
  return String(file || '').replace(/\.\w+$/i, '')
}

export function exportLibretroSave(key, storage = store()) {
  const row = listLibretroSaves(storage).find((item) => item.key === key)
  if (!row) throw new Error('这个存档已经不存在')
  return {
    platform: 'libretro', gameKey: row.file, gameName: libretroDisplayName(row.file, storage), slot: row.name,
    kind: 'manual', at: row.at, format: LIBRETRO_FORMAT, formatVersion: 1,
    files: [{ path: row.name.startsWith('即时存档') ? 'state.bin' : 'save.srm', data: row.value, encoding: 'binary' }],
  }
}

/** Removes every battery/state/archive slot of one game key; used when a local ROM is uninstalled. */
export function removeLibretroSavesFor(file, storage = store()) {
  if (!storage || !file) return false
  const keys = []
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index)
    if (!key) continue
    if (key.startsWith(ARCHIVE_PREFIX)) {
      try {
        const archive = JSON.parse(storage.getItem(key))
        if (archive?.file === file) keys.push(key)
      } catch {}
      continue
    }
    if (key.startsWith(LIBRETRO_SRAM_PREFIX) && key.slice(LIBRETRO_SRAM_PREFIX.length) === file) keys.push(key)
    else if (key.startsWith(LIBRETRO_STATE_PREFIX) && key.slice(LIBRETRO_STATE_PREFIX.length) === file) keys.push(key)
  }
  for (const key of keys) storage.removeItem(key)
  storage.removeItem(`${LIBRETRO_AT_PREFIX}${file}`)
  storage.removeItem(`${LIBRETRO_AT_PREFIX}sram.${file}`)
  storage.removeItem(`${LIBRETRO_AT_PREFIX}state.${file}`)
  storage.removeItem(`${LIBRETRO_AT_PREFIX}prefer-sram.${file}`)
  storage.removeItem(`${LIBRETRO_NAME_PREFIX}${file}`)
  return true
}

export function importLibretroSave(payload, { storage = store() } = {}) {
  if (!storage) throw new Error('本机存储不可用')
  const file = String(payload?.gameKey || '')
  if (!file) throw new Error('存档包缺少游戏标识')
  const part = (payload.files || []).find((item) => item?.data)
  const data = part?.data
  const prefix = part?.path === 'state.bin' ? LIBRETRO_STATE_PREFIX : LIBRETRO_SRAM_PREFIX
  if (!data) throw new Error('存档包没有电池存档内容')
  const valueKey = `${prefix}${file}`
  const markerKey = `${LIBRETRO_AT_PREFIX}prefer-sram.${file}`
  const timeKey = `${LIBRETRO_AT_PREFIX}${prefix === LIBRETRO_STATE_PREFIX ? 'state.' : 'sram.'}${file}`
  const before = [valueKey, markerKey, timeKey].map((key) => [key, storage.getItem(key)])
  try {
    if (prefix === LIBRETRO_SRAM_PREFIX) storage.setItem(markerKey, '1')
    else storage.removeItem(markerKey)
    storage.setItem(timeKey, String(Date.now()))
    storage.setItem(valueKey, data)
  } catch (error) {
    for (const [key, old] of before.reverse()) {
      try { if (old === null) storage.removeItem(key); else storage.setItem(key, old) } catch { /* best effort */ }
    }
    throw error
  }
  return { key: `${prefix}${file}`, name: payload.slot || '电池存档' }
}
