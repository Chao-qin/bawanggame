import { LIBRETRO_AT_PREFIX, LIBRETRO_SRAM_PREFIX } from '../libretro.js'

export const LIBRETRO_FORMAT = 'xiaochao-libretro-saves'
const store = () => { try { return globalThis.localStorage } catch { return null } }
const fileOf = (key) => key.slice(LIBRETRO_SRAM_PREFIX.length)

/** Battery saves the browser libretro runner has written, one file per ROM. */
export function listLibretroSaves(storage = store()) {
  if (!storage) return []
  const rows = []
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index)
    if (!key?.startsWith(LIBRETRO_SRAM_PREFIX)) continue
    const value = storage.getItem(key)
    if (!value) continue
    const file = fileOf(key)
    rows.push({ key, file, value, at: Number(storage.getItem(`${LIBRETRO_AT_PREFIX}${file}`)) || 0, bytes: Math.max(0, Math.floor(value.length * 0.75)) })
  }
  return rows
}

export function removeLibretroSave(key, storage = store()) {
  if (!storage) return false
  const file = fileOf(key)
  storage.removeItem(key)
  storage.removeItem(`${LIBRETRO_AT_PREFIX}${file}`)
  return true
}

export function exportLibretroSave(key, storage = store()) {
  const row = listLibretroSaves(storage).find((item) => item.key === key)
  if (!row) throw new Error('这个存档已经不存在')
  return {
    platform: 'libretro', gameKey: row.file, gameName: row.file.replace(/\.\w+$/i, ''), slot: '电池存档',
    kind: 'manual', at: row.at, format: LIBRETRO_FORMAT, formatVersion: 1,
    files: [{ path: 'save.srm', data: row.value, encoding: 'binary' }],
  }
}

export function importLibretroSave(payload, { storage = store() } = {}) {
  if (!storage) throw new Error('本机存储不可用')
  const file = String(payload?.gameKey || '')
  if (!file) throw new Error('存档包缺少游戏标识')
  const data = (payload.files || []).find((part) => part?.data)?.data
  if (!data) throw new Error('存档包没有电池存档内容')
  storage.setItem(`${LIBRETRO_SRAM_PREFIX}${file}`, data)
  storage.setItem(`${LIBRETRO_AT_PREFIX}${file}`, String(Number(payload.at) || Date.now()))
  return { key: `${LIBRETRO_SRAM_PREFIX}${file}`, name: payload.slot || '电池存档' }
}
