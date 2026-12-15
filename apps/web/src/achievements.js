// Achievements from real local behaviour only: opens, games, saves, platforms, favourites and notes. No hidden rule.
export const ACHIEVEMENTS_KEY = 'xiaochao.achievements.v1'

export const ACHIEVEMENTS = [
  { id: 'first-play', title: '第一局', desc: '打开第一款游戏', metric: 'unique', goal: 1 },
  { id: 'five-games', title: '五款入门', desc: '玩过 5 款不同的游戏', metric: 'unique', goal: 5 },
  { id: 'twenty-games', title: '老玩家', desc: '玩过 20 款不同的游戏', metric: 'unique', goal: 20 },
  { id: 'ten-opens', title: '再来一局', desc: '累计打开游戏 10 次', metric: 'opens', goal: 10 },
  { id: 'first-save', title: '留下进度', desc: '拥有第一个存档', metric: 'saves', goal: 1 },
  { id: 'five-saves', title: '存档习惯', desc: '拥有 5 个存档槽', metric: 'saves', goal: 5 },
  { id: 'three-platforms', title: '跨平台', desc: '玩过 3 个平台的游戏', metric: 'platforms', goal: 3 },
  { id: 'collector', title: '收藏家', desc: '收藏 3 款想玩的游戏', metric: 'favorites', goal: 3 },
  { id: 'note-taker', title: '记事本', desc: '给一款游戏写了笔记', metric: 'notes', goal: 1 },
]

export function readUnlocks(storage = globalThis.localStorage) {
  try {
    const value = JSON.parse(storage?.getItem(ACHIEVEMENTS_KEY) || '{}')
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  } catch { return {} }
}

/** Value and progress of every achievement; unlocked means the metric reached the goal, not that it was recorded. */
export function evaluateAchievements(stats = {}) {
  return ACHIEVEMENTS.map((item) => {
    const value = Math.max(0, Number(stats[item.metric]) || 0)
    return { ...item, value, reached: value >= item.goal }
  })
}

/** Stores first-reached dates and returns only the ones this call unlocked, for a one-time notice. */
export function recordUnlocks(evaluated, storage = globalThis.localStorage, now = Date.now) {
  const known = readUnlocks(storage)
  const added = []
  for (const item of evaluated) {
    if (!item.reached || known[item.id]) continue
    known[item.id] = now()
    added.push(item)
  }
  try { storage?.setItem(ACHIEVEMENTS_KEY, JSON.stringify(known)) } catch {}
  return added
}

export function unlockedCount(storage = globalThis.localStorage) {
  return Object.keys(readUnlocks(storage)).length
}