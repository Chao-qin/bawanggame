import { LIBRETRO_KEYS } from './keyboard/libretro-input.js'

// Deterministic frame-sync netplay (Route A): every peer runs the same core and ROM locally, steps exactly one
// emulator frame per tick and exchanges only small input frames and periodic state hashes. The server is a relay;
// nothing is streamed as video.
export const FRAME_SYNC_SCHEMA = 1
export const INPUT_DELAY_FRAMES = 4
export const HASH_INTERVAL = 30
export const FRAME_SYNC_MAX_PEERS = 4
export const FRAME_SYNC_TICK_MS = 1000 / 60
const FUTURE_TICK_WINDOW = 900

/** The libretro RetroPad button bitmask for a set of pressed keyboard codes. */
export function buttonMask(codes) {
  let mask = 0
  for (const code of codes || []) {
    const index = LIBRETRO_KEYS[code]
    if (index !== undefined) mask |= 1 << index
  }
  return mask & 0xffff
}

const CONSOLE_TWO_PORTS = new Set(['nes', 'fds', 'unf'])

/** Two-port consoles give the host port 1 and merge every guest into port 2; single-controller consoles merge all
 *  players into port 1. Every peer computes the same result from the same per-peer mask table. */
export function portMasks(system, hostId, masks) {
  const ids = Object.keys(masks || {})
  const host = Number(masks?.[hostId] || 0) & 0xffff
  let guests = 0
  for (const id of ids) if (id !== hostId) guests = (guests | (Number(masks[id]) & 0xffff)) & 0xffff
  if (CONSOLE_TWO_PORTS.has(String(system || '').toLowerCase())) return [host, guests]
  return [(host | guests) & 0xffff, 0]
}

/** The content identity both peers must agree on before a frame-sync room can start. */
export function frameSyncContent({ system, core, runtime, coreBuild, romSha256, schema = FRAME_SYNC_SCHEMA }) {
  const parts = [schema, system, core, runtime, coreBuild, romSha256].map((value) => String(value || '').trim().toLowerCase())
  if (parts.some((part) => !part || part.length > 128 || part.includes('|'))) return ''
  return parts.join('|')
}

/** The host starts the room once at least two peers are present and every current peer is ready. */
export function allPeersReady(peers, readyList) {
  const ids = (peers || []).map((peer) => peer?.id).filter(Boolean)
  if (ids.length < 2 || !Array.isArray(readyList)) return false
  return ids.every((id) => readyList.includes(id))
}

/** Lockstep input/hash buffer. A tick can advance only after the local schedule and every peer's input for that
 *  tick exist, so a slow network stalls instead of changing game state. */
export function createSyncBuffer({ localId, peers, delay = INPUT_DELAY_FRAMES }) {
  const peerIds = [...new Set((peers || []).map(String).filter(Boolean))]
  if (!peerIds.includes(localId)) peerIds.unshift(localId)
  const local = new Map()
  const remote = new Map()
  const hashes = new Map()
  const state = {
    localId: String(localId),
    peers: peerIds,
    delay: Math.max(1, Math.min(16, Number(delay) || INPUT_DELAY_FRAMES)),
  }

  function trim() {
    const floor = state.tick - state.delay * 4 - 8
    for (const key of local.keys()) if (key < floor) local.delete(key)
    for (const [id, map] of remote) {
      for (const key of map.keys()) if (key < floor) map.delete(key)
      if (!map.size) remote.delete(id)
    }
    for (const key of hashes.keys()) if (key < state.tick - HASH_INTERVAL * 4) hashes.delete(key)
  }

  function clear() {
    local.clear()
    remote.clear()
    hashes.clear()
  }

  function reset(nextTick, localMask = 0) {
    state.tick = nextTick
    clear()
    const mask = Number(localMask) & 0xffff
    for (let offset = 0; offset < state.delay; offset += 1) local.set(nextTick + offset, mask)
  }

  function schedule(tick, mask) {
    if (!Number.isInteger(tick) || tick < state.tick) return false
    local.set(tick, Number(mask) & 0xffff)
    trim()
    return true
  }

  function receiveInput(from, tick, mask) {
    const id = String(from || '')
    if (!id || id === state.localId || !peerIds.includes(id)) return false
    if (!Number.isInteger(tick) || tick < state.tick || tick > state.tick + FUTURE_TICK_WINDOW) return false
    let map = remote.get(id)
    if (!map) { map = new Map(); remote.set(id, map) }
    map.set(tick, Number(mask) & 0xffff)
    trim()
    return true
  }

  function masksAt(tick) {
    if (!Number.isInteger(tick)) return null
    if (!local.has(tick)) return null
    const masks = { [state.localId]: local.get(tick) }
    for (const id of peerIds) {
      if (id === state.localId) continue
      const mask = remote.get(id)?.get(tick)
      if (mask === undefined) return null
      masks[id] = mask
    }
    return masks
  }

  function recordHash(tick, from, hash, len) {
    const id = String(from || '')
    if (!peerIds.includes(id) || !Number.isInteger(tick) || !hash) return
    if (tick < state.tick - HASH_INTERVAL * 4 || tick > state.tick + FUTURE_TICK_WINDOW) return
    let map = hashes.get(tick)
    if (!map) { map = new Map(); hashes.set(tick, map) }
    map.set(id, { hash: String(hash), len: Number(len) || 0 })
  }

  function hashStatus(tick) {
    const map = hashes.get(tick)
    const own = map?.get(state.localId)
    if (!own) return { status: 'wait' }
    for (const id of peerIds) {
      const value = map.get(id)
      if (!value) return { status: 'wait' }
      if (value.hash !== own.hash || value.len !== own.len) return { status: 'mismatch', own, other: value }
    }
    return { status: 'agree' }
  }

  state.tick = 0
  return {
    get tick() { return state.tick },
    set tick(value) { state.tick = Math.max(0, Math.floor(Number(value) || 0)) },
    get peers() { return [...peerIds] },
    get delay() { return state.delay },
    reset, clear, schedule, receiveInput, masksAt, recordHash, hashStatus,
    localMask: (tick) => local.get(tick),
    isPeer: (id) => peerIds.includes(String(id)),
  }
}
