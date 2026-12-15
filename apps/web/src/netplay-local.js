// Which rooms were joined successfully, for the 一起玩 achievement. Count only; no names, addresses or passwords.
export const NETPLAY_KEY = 'xiaochao.netplay.v1'
const MAX_ROOMS = 50

export function readNetplay(storage = globalThis.localStorage) {
  try {
    const value = JSON.parse(storage?.getItem(NETPLAY_KEY) || '{}')
    return { count: Math.max(0, Number(value?.count) || 0), lastAt: Number(value?.lastAt) || 0, rooms: Array.isArray(value?.rooms) ? value.rooms.slice(-MAX_ROOMS) : [] }
  } catch { return { count: 0, lastAt: 0, rooms: [] } }
}

export function markNetplayRoom(storage = globalThis.localStorage, now = Date.now) {
  const state = readNetplay(storage)
  const next = { count: state.count + 1, lastAt: now(), rooms: [...state.rooms, now()].slice(-MAX_ROOMS) }
  try { storage?.setItem(NETPLAY_KEY, JSON.stringify(next)) } catch {}
  return next
}

export function netplayRoomCount(storage = globalThis.localStorage) {
  return readNetplay(storage).count
}