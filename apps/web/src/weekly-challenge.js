// A weekly challenge chosen from a fixed rotation, measured only with local data that actually carries dates.
export const WEEKLY_KEY = 'xiaochao.weekly.v1'
const DAY = 24 * 60 * 60 * 1000

export const WEEKLY_CHALLENGES = [
  { id: 'play-two', title: '本周开两局', desc: '这周打开 2 款不同的游戏', metric: 'games', goal: 2 },
  { id: 'make-save', title: '留下一次进度', desc: '这周新增 1 个存档', metric: 'saves', goal: 1 },
  { id: 'wishlist-one', title: '种下一颗草', desc: '这周收藏 1 款想玩的游戏', metric: 'favorites', goal: 1 },
  { id: 'note-one', title: '记一笔', desc: '这周给一款游戏写笔记', metric: 'notes', goal: 1 },
]

/** Monday 00:00 local time, so "this week" matches what the player sees on a calendar. */
export function weekStart(date = new Date()) {
  const value = new Date(date)
  value.setHours(0, 0, 0, 0)
  const day = (value.getDay() + 6) % 7
  value.setDate(value.getDate() - day)
  return value
}

export function weekKey(date = new Date()) {
  const start = weekStart(date)
  const year = start.getFullYear()
  const first = weekStart(new Date(year, 0, 4))
  const index = Math.round((start - first) / (7 * DAY)) + 1
  return `${year}-W${String(index).padStart(2, '0')}`
}

export function weekEnd(date = new Date()) {
  return new Date(weekStart(date).getTime() + 7 * DAY)
}

/** Same challenge for everyone in the same week; it changes on Monday, not on every render. */
export function challengeForWeek(date = new Date()) {
  const start = weekStart(date)
  const first = weekStart(new Date(start.getFullYear(), 0, 4))
  const index = Math.floor((start - first) / (7 * DAY))
  return WEEKLY_CHALLENGES[((index % WEEKLY_CHALLENGES.length) + WEEKLY_CHALLENGES.length) % WEEKLY_CHALLENGES.length]
}

export function weekStats({ plays = [], saves = [], favorites = [], notes = [] } = {}, date = new Date()) {
  const from = weekStart(date).getTime()
  const inWeek = (value) => Number(value) >= from
  return {
    games: (plays || []).filter((item) => inWeek(item.created_at)).length,
    saves: (saves || []).filter((item) => inWeek(item.at)).length,
    favorites: (favorites || []).filter((item) => inWeek(item.addedAt)).length,
    notes: (notes || []).filter((item) => inWeek(item.at)).length,
  }
}

export function evaluateWeekly(date = new Date(), stats = {}) {
  const challenge = challengeForWeek(date)
  const value = Math.max(0, Number(stats?.[challenge.metric]) || 0)
  return { ...challenge, value, reached: value >= challenge.goal, key: weekKey(date) }
}

export function readWeeklyDone(storage = globalThis.localStorage) {
  try {
    const value = JSON.parse(storage?.getItem(WEEKLY_KEY) || '{}')
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  } catch { return {} }
}

/** Records the week once; returns true only the first time this week's challenge was completed. */
export function recordWeeklyDone(key, storage = globalThis.localStorage, now = Date.now) {
  const done = readWeeklyDone(storage)
  if (done[key]) return false
  done[key] = now()
  // Keep only the recent weeks: this is a streak marker, not a log.
  const keys = Object.keys(done).sort().slice(-12)
  const trimmed = Object.fromEntries(keys.map((item) => [item, done[item]]))
  try { storage?.setItem(WEEKLY_KEY, JSON.stringify(trimmed)) } catch {}
  return true
}

export function weeklyStreak(storage = globalThis.localStorage, date = new Date()) {
  const done = readWeeklyDone(storage)
  let streak = 0
  let cursor = weekStart(date)
  while (done[weekKey(cursor)]) {
    streak += 1
    cursor = new Date(cursor.getTime() - 7 * DAY)
  }
  return streak
}