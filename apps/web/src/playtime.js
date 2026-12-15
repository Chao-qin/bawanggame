// Local active play time for F01 and the achievement wall: visible time only, per game, per day, split by hour.
import { dateKey } from './daily.js'

export const PLAYTIME_KEY = 'xiaochao.playtime.v1'
export const HOURS_KEY = 'xiaochao.playhours.v1'

function readAll(key, storage) {
  try {
    const value = JSON.parse(storage?.getItem(key) || '{}')
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  } catch { return {} }
}

function writeAll(key, value, storage) {
  try { storage?.setItem(key, JSON.stringify(value)) } catch {}
}

export function playtimeFor(gameKey, date = new Date(), storage = globalThis.localStorage) {
  return Math.max(0, Number(readAll(PLAYTIME_KEY, storage)[dateKey(date)]?.[gameKey]) || 0)
}

export function totalPlaytime(storage = globalThis.localStorage) {
  return Object.values(readAll(PLAYTIME_KEY, storage)).reduce((sum, day) => sum + Object.values(day).reduce((inner, ms) => inner + (Number(ms) || 0), 0), 0)
}

/** Minutes of play for one platform, across games and days. Keys are `<kind>:<local|server>:<file>`. */
export function platformPlaytime(kind, storage = globalThis.localStorage) {
  const prefix = `${kind}:`
  return Object.values(readAll(PLAYTIME_KEY, storage)).reduce((sum, day) => sum + Object.entries(day)
    .filter(([key]) => key.startsWith(prefix))
    .reduce((inner, [, ms]) => inner + (Number(ms) || 0), 0), 0)
}

export function addPlaytime(gameKey, ms, date = new Date(), storage = globalThis.localStorage) {
  const amount = Math.max(0, Math.round(Number(ms) || 0))
  if (!gameKey || !amount) return playtimeFor(gameKey, date, storage)
  const all = readAll(PLAYTIME_KEY, storage)
  const key = dateKey(date)
  all[key] = { ...(all[key] || {}), [gameKey]: (Number(all[key]?.[gameKey]) || 0) + amount }
  // A year of days is enough for the 10-hour goal and stays small.
  const keep = Object.keys(all).sort().slice(-400)
  writeAll(PLAYTIME_KEY, Object.fromEntries(keep.map((item) => [item, all[item]])), storage)
  return all[key][gameKey]
}

/** Adds a visible interval to hour buckets, splitting at every hour boundary and across midnight. */
export function addHourSegment(start, end, storage = globalThis.localStorage) {
  const from = Number(start)
  const to = Number(end)
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return
  const all = readAll(HOURS_KEY, storage)
  let cursor = new Date(from)
  cursor.setMinutes(0, 0, 0)
  while (cursor.getTime() < to) {
    const next = new Date(cursor)
    next.setHours(cursor.getHours() + 1)
    const pieceEnd = Math.min(to, next.getTime())
    const startInHour = Math.max(from, cursor.getTime())
    const day = dateKey(cursor)
    const hour = cursor.getHours()
    all[day] = { ...(all[day] || {}), [hour]: (Number(all[day]?.[hour]) || 0) + Math.max(0, pieceEnd - startInHour) }
    cursor = next
  }
  const keep = Object.keys(all).sort().slice(-400)
  writeAll(HOURS_KEY, Object.fromEntries(keep.map((item) => [item, all[item]])), storage)
}

/** 00:00–04:59 play time, as the 夜猫子 achievement describes it. */
export function nightPlaytime(storage = globalThis.localStorage) {
  return Object.values(readAll(HOURS_KEY, storage)).reduce((sum, day) => sum + [0, 1, 2, 3, 4]
    .reduce((inner, hour) => inner + (Number(day?.[hour]) || 0), 0), 0)
}

/**
 * Counts visible time until stopped. Hiding the page pauses the clock, so a game left in the background does not earn
 * the daily goal. Safe without a real document (tests, prerender).
 */
export function startPlayClock(game, { win = globalThis.window, doc = globalThis.document, now = () => Date.now(), storage = globalThis.localStorage } = {}) {
  const gameKey = `${game?.kind || ''}:${game?.local ? 'local' : 'server'}:${game?.file || ''}`
  if (!gameKey || !doc?.addEventListener) return () => {}
  const segments = []
  let total = 0
  let stopped = false
  let activeSince = doc.visibilityState === 'hidden' ? null : now()
  const settle = () => {
    if (activeSince === null) return
    const end = now()
    if (end > activeSince) {
      total += end - activeSince
      segments.push([activeSince, end])
    }
    activeSince = null
  }
  const onVisibility = () => {
    if (doc.visibilityState === 'hidden') settle()
    else if (activeSince === null) activeSince = now()
  }
  doc.addEventListener('visibilitychange', onVisibility)
  win?.addEventListener?.('pagehide', settle)
  return () => {
    if (stopped) return
    stopped = true
    settle()
    doc.removeEventListener('visibilitychange', onVisibility)
    win?.removeEventListener?.('pagehide', settle)
    addPlaytime(gameKey, total, new Date(), storage)
    for (const [start, end] of segments) addHourSegment(start, end, storage)
  }
}