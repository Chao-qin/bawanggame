// F01 每日一局: one deterministic pick per local day, one replacement, completion based on real play time or a save.
export const DAILY_KEY = 'xiaochao.daily.v1'
export const DAILY_GOAL_MS = 10 * 60 * 1000

export function dateKey(date = new Date()) {
  const value = new Date(date)
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
}

export function gameDayKey(game) {
  return `${game?.kind || ''}:${game?.local ? 'local' : 'server'}:${game?.file || ''}`
}

function hash(text) {
  let value = 0
  for (const char of String(text)) value = (value * 31 + char.codePointAt(0)) >>> 0
  return value
}

/** Same day and same catalogue give the same game; the offset is the one allowed replacement. */
export function pickForDay(games, key, offset = 0) {
  const list = (games || []).filter((game) => game?.file)
  if (!list.length) return null
  return list[((hash(key) + offset) % list.length + list.length) % list.length]
}

const emptyState = { dateKey: '', offset: 0, pickedKey: '', pickedGame: null, completedAt: 0, streak: 0, lastCompletedDate: '', history: [] }
const snapshot = (game) => (game?.file ? { kind: game.kind, file: game.file, name: game.name || game.file, local: !!game.local } : null)

export function readDaily(storage = globalThis.localStorage) {
  try {
    const value = JSON.parse(storage?.getItem(DAILY_KEY) || 'null')
    return value && typeof value === 'object' ? { ...emptyState, ...value, history: Array.isArray(value.history) ? value.history : [] } : { ...emptyState }
  } catch { return { ...emptyState } }
}

function writeDaily(state, storage) {
  try { storage?.setItem(DAILY_KEY, JSON.stringify(state)) } catch {}
  return state
}

/** Freezes today's pick the first time it is needed; a new day keeps the streak but resets the pick and its completion. */
export function ensureDaily(games, date = new Date(), storage = globalThis.localStorage) {
  const key = dateKey(date)
  const previous = readDaily(storage)
  const list = (games || []).filter((game) => game?.file)
  if (!list.length) return previous
  // Today's pick is frozen, even while a slow catalogue has not listed it yet: a reload must not reroll it.
  if (previous.dateKey === key && previous.pickedKey) return previous
  const picked = pickForDay(list, key, 0)
  return writeDaily({
    ...previous,
    dateKey: key,
    offset: 0,
    pickedKey: gameDayKey(picked),
    pickedGame: snapshot(picked),
    completedAt: 0,
  }, storage)
}

/** One replacement per day; with fewer than two games there is nothing to swap to. */
export function replaceDaily(games, date = new Date(), storage = globalThis.localStorage) {
  const current = ensureDaily(games, date, storage)
  const list = (games || []).filter((game) => game?.file)
  if (current.offset > 0) return { ok: false, error: '今天已经换过一次了', state: current }
  if (list.length < 2) return { ok: false, error: '至少要有两款游戏才能换', state: current }
  let picked = null
  for (let offset = 1; offset < list.length; offset += 1) {
    const candidate = pickForDay(list, current.dateKey, offset)
    if (candidate && gameDayKey(candidate) !== current.pickedKey) { picked = candidate; break }
  }
  if (!picked) return { ok: false, error: '没有别的游戏可换', state: current }
  const state = writeDaily({ ...current, offset: current.offset + 1, pickedKey: gameDayKey(picked), pickedGame: snapshot(picked) }, storage)
  return { ok: true, state }
}

/** Marks today complete once and extends the streak only from yesterday. Returns whether this call completed it. */
export function markDailyComplete(date = new Date(), storage = globalThis.localStorage, now = Date.now) {
  const key = dateKey(date)
  const state = readDaily(storage)
  if (state.dateKey !== key || state.completedAt) return { completed: false, state }
  const yesterday = dateKey(new Date(date.getTime() - 24 * 60 * 60 * 1000))
  const streak = (state.lastCompletedDate === yesterday ? state.streak : 0) + 1
  const history = [...new Set([...(state.history || []), key])].slice(-60)
  const next = writeDaily({ ...state, completedAt: now(), lastCompletedDate: key, streak, history }, storage)
  return { completed: true, state: next }
}

/** A streak is only shown while it is alive: today or yesterday completed. */
export function dailyStreak(storage = globalThis.localStorage, date = new Date()) {
  const state = readDaily(storage)
  const today = dateKey(date)
  const yesterday = dateKey(new Date(new Date(date).getTime() - 24 * 60 * 60 * 1000))
  return state.lastCompletedDate === today || state.lastCompletedDate === yesterday ? state.streak : 0
}

export function dailyCompletedDays(storage = globalThis.localStorage) {
  return readDaily(storage).history.length
}