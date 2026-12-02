import { browserStorage } from '../storage.js'

// 画面方案: how big the game picture is and where it sits in its box, set by the player (设置 → 画面 → 调整画面).
// One place for every game of a runtime family ('phone' for J2ME and MRP, 'flash'), and a game can keep its own:
//   { [family]: { all: place, games: { [gameId]: place } } }
//   place = { zoom, x, y }: zoom multiplies the 「画面缩放」 size; x, y move the picture's centre by fractions of the box.
export const SCREEN_PLACE_KEY = 'xiaochao.screenPlace.v1'
export const SCREEN_PLACE_EVENT = 'xiaochao:screenplace'
export const ZOOM_RANGE = Object.freeze({ min: 0.5, max: 3, step: 0.05 })
export const DEFAULT_SCREEN_PLACE = Object.freeze({ zoom: 1, x: 0, y: 0 })

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

export function clampZoom(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return 1
  return Math.round(clamp(number, ZOOM_RANGE.min, ZOOM_RANGE.max) * 100) / 100
}

export function normalizePlace(value) {
  const source = value && typeof value === 'object' ? value : {}
  const offset = (key) => (Number.isFinite(Number(source[key])) ? Math.round(clamp(Number(source[key]), -1, 1) * 1000) / 1000 : 0)
  return { zoom: source.zoom == null ? 1 : clampZoom(source.zoom), x: offset('x'), y: offset('y') }
}

export const isDefaultPlace = (place) => place.zoom === 1 && place.x === 0 && place.y === 0

function readAll(storage) {
  try {
    const value = JSON.parse(storage?.getItem(SCREEN_PLACE_KEY) || 'null')
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  } catch {
    return {}
  }
}

/** The place a game uses, and whether it is its own ('game') or its family's ('all'). */
export function readScreenPlace(family, game, storage = browserStorage()) {
  const entry = readAll(storage)[family] || {}
  const own = game && entry.games && typeof entry.games === 'object' ? entry.games[game] : null
  return own ? { place: normalizePlace(own), scope: 'game' } : { place: normalizePlace(entry.all), scope: 'all' }
}

function save(storage, target, family, change) {
  const all = readAll(storage)
  const entry = { all: all[family]?.all, games: { ...(all[family]?.games || {}) } }
  change(entry)
  try {
    storage.setItem(SCREEN_PLACE_KEY, JSON.stringify({ ...all, [family]: entry }))
  } catch {
    return false
  }
  try { target?.dispatchEvent?.(new CustomEvent(SCREEN_PLACE_EVENT, { detail: { family } })) } catch {}
  return true
}

/** Saves a place for one game (`scope` 'game') or for every game of the family ('all'). Returns whether it was saved. */
export function writeScreenPlace(family, game, { place, scope }, { storage = browserStorage(), target = globalThis } = {}) {
  return save(storage, target, family, (entry) => {
    if (scope === 'game' && game) entry.games[game] = normalizePlace(place)
    else entry.all = normalizePlace(place)
  })
}

/** The game goes back to its family's place. Returns whether it was saved. */
export function forgetGamePlace(family, game, { storage = browserStorage(), target = globalThis } = {}) {
  return save(storage, target, family, (entry) => { delete entry.games[game] })
}
