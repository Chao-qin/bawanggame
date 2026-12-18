// Device records: which browsers/installs have used this copy of the app. Local-only; it is a record, not a login.
export const DEVICES_KEY = 'xiaochao.devices.v1'
export const CURRENT_DEVICE_KEY = 'xiaochao.device.current.v1'
export const MAX_DEVICES = 10

function read(storage, key) {
  try { return storage?.getItem(key) ?? null } catch { return null }
}

function parseDevices(storage) {
  try {
    const value = JSON.parse(read(storage, DEVICES_KEY) || '[]')
    return Array.isArray(value) ? value.filter((item) => item && typeof item.id === 'string' && item.id) : []
  } catch { return [] }
}

function saveDevices(storage, list) {
  try { storage?.setItem(DEVICES_KEY, JSON.stringify(list.slice(-MAX_DEVICES))) } catch {}
}

function newId() {
  try { return globalThis.crypto?.randomUUID?.() || `dev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}` } catch { return `dev-${Date.now()}` }
}

/** A readable name from the pointer and screen, never the user-agent string. */
export function deviceName(win = globalThis.window) {
  const coarse = Boolean(win?.matchMedia?.('(pointer: coarse)').matches)
  const narrow = Number(win?.innerWidth || 0) > 0 && Number(win.innerWidth) < 720
  return coarse && narrow ? '手机浏览器' : coarse ? '平板浏览器' : '桌面浏览器'
}

export function readDevices(storage = globalThis.localStorage) {
  return parseDevices(storage).slice().sort((a, b) => Number(b.lastSeenAt || 0) - Number(a.lastSeenAt || 0))
}

export function currentDeviceId(storage = globalThis.localStorage) {
  return read(storage, CURRENT_DEVICE_KEY)
}

/** Records this device once, then only moves its last-seen time; a removed record comes back on the next visit. */
export function registerDevice({ storage = globalThis.localStorage, win = globalThis.window, name, now = Date.now } = {}) {
  const at = now()
  const list = parseDevices(storage)
  let id = currentDeviceId(storage)
  let record = id ? list.find((item) => item.id === id) : null
  if (!record) {
    id = newId()
    record = { id, name: name || deviceName(win), firstSeenAt: at, lastSeenAt: at }
    list.push(record)
  } else {
    record.lastSeenAt = at
    if (name) record.name = name
  }
  saveDevices(storage, list)
  try { storage?.setItem(CURRENT_DEVICE_KEY, id) } catch {}
  return record
}

/** Forgets one record. Saves and games are untouched, and the current record can be removed too. */
export function removeDevice(id, storage = globalThis.localStorage) {
  const list = parseDevices(storage).filter((item) => item.id !== id)
  saveDevices(storage, list)
  if (currentDeviceId(storage) === id) {
    try { storage?.removeItem?.(CURRENT_DEVICE_KEY) } catch {}
  }
  return list
}

/** The code is hidden in the middle: enough to recognise a backup, not enough to leak it on a screenshot. */
export function maskSyncCode(formatted) {
  const text = String(formatted || '').replace(/[^A-Z0-9]/gi, '').toUpperCase()
  if (!text) return ''
  if (text.length <= 8) return text
  return `${text.slice(0, 4)} •••• ${text.slice(-4)}`
}