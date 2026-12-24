// Input event lockstep buffer for deterministic Flash shared-control rooms. Every peer runs the same SWF locally;
// each tick merges the events every peer scheduled for that frame in a stable order before stepping the player.
export const FLASH_SYNC_DELAY = 4
const FUTURE_TICK_WINDOW = 900
const MAX_EVENTS = 32

const cloneEvents = (events) => (Array.isArray(events) ? events.slice(0, MAX_EVENTS).map((event) => ({ ...event })) : [])

export function createFlashSyncBuffer({ localId, peers, delay = FLASH_SYNC_DELAY }) {
  const peerIds = [...new Set((peers || []).map(String).filter(Boolean))]
  if (!peerIds.includes(String(localId))) peerIds.unshift(String(localId))
  const local = new Map()
  const remote = new Map()
  const state = {
    localId: String(localId),
    peers: peerIds,
    delay: Math.max(1, Math.min(16, Number(delay) || FLASH_SYNC_DELAY)),
    tick: 0,
  }

  function trim() {
    const floor = state.tick - state.delay * 4 - 8
    for (const key of local.keys()) if (key < floor) local.delete(key)
    for (const [id, map] of remote) {
      for (const key of map.keys()) if (key < floor) map.delete(key)
      if (!map.size) remote.delete(id)
    }
  }

  function clear() {
    local.clear()
    remote.clear()
  }

  function reset(nextTick, localEvents = []) {
    state.tick = nextTick
    clear()
    for (let offset = 0; offset < state.delay; offset += 1) local.set(nextTick + offset, cloneEvents(localEvents))
  }

  function schedule(tick, events) {
    if (!Number.isInteger(tick) || tick < state.tick) return false
    local.set(tick, cloneEvents(events))
    trim()
    return true
  }

  function receiveInput(from, tick, events) {
    const id = String(from || '')
    if (!id || id === state.localId || !peerIds.includes(id)) return false
    if (!Number.isInteger(tick) || tick < state.tick || tick > state.tick + FUTURE_TICK_WINDOW) return false
    let map = remote.get(id)
    if (!map) { map = new Map(); remote.set(id, map) }
    map.set(tick, cloneEvents(events))
    trim()
    return true
  }

  function eventsAt(tick) {
    if (!Number.isInteger(tick) || !local.has(tick)) return null
    const merged = { [state.localId]: local.get(tick) }
    for (const id of peerIds) {
      if (id === state.localId) continue
      const events = remote.get(id)?.get(tick)
      if (events === undefined) return null
      merged[id] = events
    }
    return merged
  }

  return { reset, clear, schedule, receiveInput, eventsAt, get tick() { return state.tick }, set tick(value) { state.tick = Math.max(0, Math.floor(Number(value) || 0)) }, get delay() { return state.delay }, get peers() { return [...peerIds] } }
}
