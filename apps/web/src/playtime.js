// Local active play time for F01: only time with the page visible counts, and only the last 14 days are kept.
import { dateKey } from './daily.js'

export const PLAYTIME_KEY = 'xiaochao.playtime.v1'

function readAll(storage) {
  try {
    const value = JSON.parse(storage?.getItem(PLAYTIME_KEY) || '{}')
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  } catch { return {} }
}

function writeAll(value, storage) {
  try { storage?.setItem(PLAYTIME_KEY, JSON.stringify(value)) } catch {}
}

export function playtimeFor(gameKey, date = new Date(), storage = globalThis.localStorage) {
  return Math.max(0, Number(readAll(storage)[dateKey(date)]?.[gameKey]) || 0)
}

export function addPlaytime(gameKey, ms, date = new Date(), storage = globalThis.localStorage) {
  const amount = Math.max(0, Math.round(Number(ms) || 0))
  if (!gameKey || !amount) return playtimeFor(gameKey, date, storage)
  const all = readAll(storage)
  const key = dateKey(date)
  all[key] = { ...(all[key] || {}), [gameKey]: (Number(all[key]?.[gameKey]) || 0) + amount }
  // Keep the ledger small: this is a 10-minute goal, not an analytics store.
  const keep = Object.keys(all).sort().slice(-14)
  writeAll(Object.fromEntries(keep.map((item) => [item, all[item]])), storage)
  return all[key][gameKey]
}

/**
 * Counts visible time until stopped. Hiding the page pauses the clock, so a game left in the background does not earn
 * the daily goal. Safe without a real document (tests, prerender).
 */
export function startPlayClock(game, { win = globalThis.window, doc = globalThis.document, now = () => Date.now(), storage = globalThis.localStorage } = {}) {
  const gameKey = `${game?.kind || ''}:${game?.local ? 'local' : 'server'}:${game?.file || ''}`
  if (!gameKey || !doc?.addEventListener) return () => {}
  let total = 0
  let stopped = false
  let activeSince = doc.visibilityState === 'hidden' ? null : now()
  const settle = () => {
    if (activeSince === null) return
    total += Math.max(0, now() - activeSince)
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
  }
}