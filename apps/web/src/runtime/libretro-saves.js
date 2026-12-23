import { LIBRETRO_AT_PREFIX, LIBRETRO_NAME_PREFIX, LIBRETRO_SRAM_PREFIX, LIBRETRO_STATE_PREFIX } from '../libretro.js'

export const LIBRETRO_FORMAT = 'xiaochao-libretro-saves'
export const LIBRETRO_SLOT_PREFIX = 'xiaochao.libretro.slot.'
const ARCHIVE_PREFIX = 'xiaochao.libretro.archive.'
const store = () => { try { return globalThis.localStorage } catch { return null } }
const prefixOf = (key) => key.startsWith(LIBRETRO_STATE_PREFIX) ? LIBRETRO_STATE_PREFIX : key.startsWith(LIBRETRO_SRAM_PREFIX) ? LIBRETRO_SRAM_PREFIX : null
const fileOf = (key) => key.slice(prefixOf(key).length)
const RESERVED_SLOT_NAMES = new Set(['电池存档', '即时存档', '即时存档备份'])

export function bytesToBase64(bytes) {
  const array = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || [])
  let text = ''
  for (let index = 0; index < array.length; index += 0x8000) text += String.fromCharCode(...array.subarray(index, index + 0x8000))
  return btoa(text)
}

export function base64ToBytes(value) {
  const text = atob(String(value || ''))
  const bytes = new Uint8Array(text.length)
  for (let index = 0; index < text.length; index += 1) bytes[index] = text.charCodeAt(index)
  return bytes
}

function parseSlot(key, raw) {
  try {
    const slot = JSON.parse(raw)
    if (!slot || typeof slot.file !== 'string' || !slot.file) return null
    const state = typeof slot.state === 'string' ? slot.state : ''
    const sram = typeof slot.sram === 'string' ? slot.sram : ''
    if (!state && !sram) return null
    const rawName = String(slot.name || '手动存档').slice(0, 80)
    // Slots saved before reserved names were blocked must not appear next to an automatic row with the same name.
    const name = RESERVED_SLOT_NAMES.has(rawName) ? `${rawName}（手动）`.slice(0, 80) : rawName
    return {
      key, file: slot.file, name, at: Number(slot.at) || 0,
      state, sram, kind: 'manual', value: state || sram,
      bytes: Math.max(0, Math.floor((state.length + sram.length) * 0.75)),
    }
  } catch { return null }
}

function slotKeys(storage) {
  const keys = []
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index)
    if (key?.startsWith(LIBRETRO_SLOT_PREFIX)) keys.push(key)
  }
  return keys
}

export function readLibretroSlot(key, storage = store()) {
  if (!storage || !key?.startsWith(LIBRETRO_SLOT_PREFIX)) return null
  const raw = storage.getItem(key)
  return raw ? parseSlot(key, raw) : null
}

/** Battery/state/archive saves the browser libretro runner has written, plus our named manual slots. */
export function listLibretroSaves(storage = store()) {
  if (!storage) return []
  const rows = []
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index)
    if (!key) continue
    if (key.startsWith(LIBRETRO_SLOT_PREFIX)) {
      const slot = parseSlot(key, storage.getItem(key))
      if (slot) rows.push(slot)
      continue
    }
    if (key.startsWith(ARCHIVE_PREFIX)) {
      try {
        const archive = JSON.parse(storage.getItem(key))
        if (archive.file && archive.value) rows.push({ key, file: archive.file, value: archive.value, name: '即时存档备份', kind: 'auto', at: archive.at || 0, bytes: Math.floor(archive.value.length * 0.75) })
      } catch {}
      continue
    }
    if (!prefixOf(key)) continue
    const value = storage.getItem(key)
    if (!value) continue
    const file = fileOf(key)
    rows.push({ key, file, value, name: prefixOf(key) === LIBRETRO_STATE_PREFIX ? '即时存档' : '电池存档', kind: 'auto', at: Number(storage.getItem(`${LIBRETRO_AT_PREFIX}${prefixOf(key) === LIBRETRO_STATE_PREFIX ? 'state.' : 'sram.'}${file}`) || storage.getItem(`${LIBRETRO_AT_PREFIX}${file}`)) || 0, bytes: Math.max(0, Math.floor(value.length * 0.75)) })
  }
  return rows
}

/** Saves a named manual slot holding the current core state and battery RAM (empty strings are allowed for one half). */
export function saveLibretroSlot(file, name, { state = '', sram = '' } = {}, storage = store()) {
  if (!storage) throw new Error('本机存储不可用')
  if (!file) throw new Error('缺少游戏标识')
  if (!state && !sram) throw new Error('当前没有可保存的进度')
  const at = Date.now()
  let clean = String(name || '').trim().slice(0, 80) || `存档 ${at}`
  // The automatic rows keep the reserve names; a manual slot must not impersonate one in the save lists.
  if (RESERVED_SLOT_NAMES.has(clean)) clean = `${clean}（手动）`.slice(0, 80)
  let key = `${LIBRETRO_SLOT_PREFIX}${at}.${file}`
  for (let suffix = 0; storage.getItem(key); suffix += 1) key = `${LIBRETRO_SLOT_PREFIX}${at}-${suffix}.${file}`
  try {
    storage.setItem(key, JSON.stringify({ file, name: clean, at, state, sram }))
  } catch (error) {
    throw new Error('保存失败：本机存储空间不足或不可用。', { cause: error })
  }
  return { key, file, name: clean, at, state, sram, kind: 'manual', bytes: Math.max(0, Math.floor((state.length + sram.length) * 0.75)) }
}

export function removeLibretroSave(key, storage = store()) {
  if (!storage || !key) return false
  if (key?.startsWith(ARCHIVE_PREFIX) || key?.startsWith(LIBRETRO_SLOT_PREFIX)) { storage.removeItem(key); return true }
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
  const slot = key.startsWith(LIBRETRO_SLOT_PREFIX) ? readLibretroSlot(key, storage) : null
  const files = slot
    ? [
      ...(slot.sram ? [{ path: 'save.srm', data: slot.sram, encoding: 'binary' }] : []),
      ...(slot.state ? [{ path: 'state.bin', data: slot.state, encoding: 'binary' }] : []),
    ]
    : [{ path: row.name.startsWith('即时存档') ? 'state.bin' : 'save.srm', data: row.value, encoding: 'binary' }]
  if (!files.length) throw new Error('这个存档没有内容')
  return {
    platform: 'libretro', gameKey: row.file, gameName: libretroDisplayName(row.file, storage), slot: row.name,
    kind: 'manual', at: row.at, format: LIBRETRO_FORMAT, formatVersion: 1, files,
  }
}

/** Removes every battery/state/archive/slot of one game key; used when a local ROM is uninstalled. */
export function removeLibretroSavesFor(file, storage = store()) {
  if (!storage || !file) return false
  const keys = []
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index)
    if (!key) continue
    if (key.startsWith(LIBRETRO_SLOT_PREFIX)) {
      const slot = parseSlot(key, storage.getItem(key))
      if (slot?.file === file) keys.push(key)
      continue
    }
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

function writeActive(file, { state = '', sram = '' }, storage, { preferSram = false } = {}) {
  const now = String(Date.now())
  const stateKey = `${LIBRETRO_STATE_PREFIX}${file}`
  const sramKey = `${LIBRETRO_SRAM_PREFIX}${file}`
  const markerKey = `${LIBRETRO_AT_PREFIX}prefer-sram.${file}`
  const stateTimeKey = `${LIBRETRO_AT_PREFIX}state.${file}`
  const sramTimeKey = `${LIBRETRO_AT_PREFIX}sram.${file}`
  const keys = [stateKey, sramKey, markerKey, stateTimeKey, sramTimeKey]
  const before = keys.map((key) => [key, storage.getItem(key)])
  const set = (key, value) => { if (value === null) storage.removeItem(key); else storage.setItem(key, value) }
  try {
    if (state) { set(stateKey, state); set(stateTimeKey, now) }
    if (sram) { set(sramKey, sram); set(sramTimeKey, now) }
    if (preferSram) set(markerKey, '1')
    else if (state) set(markerKey, null)
  } catch (error) {
    for (const [key, old] of before.reverse()) {
      try { set(key, old) } catch { /* best effort */ }
    }
    throw error
  }
}

/** Points the next game launch at a slot (manual, archive backup, battery or quick state). */
export function restoreLibretroSave(key, storage = store()) {
  if (!storage) throw new Error('本机存储不可用')
  if (!key) throw new Error('这个存档已经不存在')
  if (key?.startsWith(LIBRETRO_SLOT_PREFIX)) {
    const slot = readLibretroSlot(key, storage)
    if (!slot) throw new Error('这个存档已经不存在')
    writeActive(slot.file, { state: slot.state, sram: slot.sram }, storage, { preferSram: !slot.state && Boolean(slot.sram) })
    return { key, file: slot.file, name: slot.name }
  }
  if (key?.startsWith(ARCHIVE_PREFIX)) {
    let archive
    try { archive = JSON.parse(storage.getItem(key)) } catch {}
    if (!archive?.file || !archive?.value) throw new Error('这个存档已经不存在')
    writeActive(archive.file, { state: archive.value }, storage)
    return { key, file: archive.file, name: '即时存档备份' }
  }
  if (prefixOf(key) === LIBRETRO_STATE_PREFIX) {
    const file = fileOf(key)
    const value = storage.getItem(key)
    if (!value) throw new Error('这个存档已经不存在')
    writeActive(file, { state: value }, storage)
    return { key, file, name: '即时存档' }
  }
  if (prefixOf(key) === LIBRETRO_SRAM_PREFIX) {
    const file = fileOf(key)
    const value = storage.getItem(key)
    if (!value) throw new Error('这个存档已经不存在')
    writeActive(file, { sram: value }, storage, { preferSram: true })
    return { key, file, name: '电池存档' }
  }
  throw new Error('这个存档已经不存在')
}

export function importLibretroSave(payload, { storage = store(), name: importName, replace = false } = {}) {
  if (!storage) throw new Error('本机存储不可用')
  const file = String(payload?.gameKey || '')
  if (!file) throw new Error('存档包缺少游戏标识')
  const files = (payload.files || []).filter((item) => item?.data)
  if (!files.length) throw new Error('存档包没有电池存档内容')
  const statePart = files.find((item) => item.path === 'state.bin')
  const sramPart = files.find((item) => item.path !== 'state.bin')
  const slotName = String(importName || payload.slot || '').trim()
  const manualName = slotName && !RESERVED_SLOT_NAMES.has(slotName)
  if (manualName || (statePart && sramPart)) {
    const baseName = (slotName || '手动存档').slice(0, 80)
    const slots = slotKeys(storage).map((key) => parseSlot(key, storage.getItem(key))).filter((slot) => slot?.file === file)
    let name = baseName
    let existing = slots.find((slot) => slot.name === name)
    if (existing && !replace) {
      // Importing (or copying) into a name that already exists keeps both slots instead of overwriting the source.
      existing = undefined
      let picked = ''
      for (let index = 2; index < 100; index += 1) {
        const candidate = `${baseName} ${index}`.slice(0, 80)
        if (!slots.some((slot) => slot.name === candidate)) { picked = candidate; break }
      }
      if (!picked) {
        // Even a pathological list full of numbered copies gets a unique timestamped name rather than a duplicate.
        // Keep the timestamp suffix inside the 80-character field even when the incoming name already fills it.
        const stem = baseName.slice(0, 60)
        for (let suffix = 0; suffix < 1000; suffix += 1) {
          const candidate = `${stem} ${Date.now() + suffix}`.slice(0, 80)
          if (!slots.some((slot) => slot.name === candidate)) { picked = candidate; break }
        }
        if (!picked) picked = `存档 ${Date.now()}`.slice(0, 80)
      }
      name = picked
    }
    const at = Date.now()
    let key = existing?.key
    if (!key) {
      key = `${LIBRETRO_SLOT_PREFIX}${at}.${file}`
      for (let suffix = 0; storage.getItem(key); suffix += 1) key = `${LIBRETRO_SLOT_PREFIX}${at}-${suffix}.${file}`
    }
    const record = { file, name, at, state: statePart?.data || '', sram: sramPart?.data || '' }
    try { storage.setItem(key, JSON.stringify(record)) } catch (error) { throw new Error('保存失败：本机存储空间不足或不可用。', { cause: error }) }
    return { key, name }
  }
  const part = statePart || files[0]
  const prefix = part.path === 'state.bin' ? LIBRETRO_STATE_PREFIX : LIBRETRO_SRAM_PREFIX
  const data = part.data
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
