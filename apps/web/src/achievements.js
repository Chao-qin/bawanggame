// Achievements from real local behaviour only. The first nine follow the V2 blueprint: play, time, saves, platforms,
// late nights, favourites, one room, a seven-day streak and an adapter-reported finish.
export const ACHIEVEMENTS_KEY = 'xiaochao.achievements.v1'

export const ACHIEVEMENTS = [
  { id: 'first-play', title: '初次启程', desc: '第一次启动任意游戏', metric: 'unique', goal: 1, format: 'count' },
  { id: 'ten-hours', title: '十小时', desc: '累计游玩 10 小时', metric: 'playMs', goal: 10 * 60 * 60 * 1000, format: 'time' },
  { id: 'save-24', title: '存档收藏家', desc: '保存 24 个存档', metric: 'saves', goal: 24, format: 'count' },
  { id: 'four-platforms', title: '平台探险家', desc: '在 4 个平台各玩 10 分钟', metric: 'platforms10', goal: 4, format: 'count' },
  { id: 'night-owl', title: '夜猫子', desc: '凌晨 0–5 点游玩 30 分钟', metric: 'nightMs', goal: 30 * 60 * 1000, format: 'time' },
  { id: 'collector-10', title: '收藏家', desc: '收藏 10 款游戏', metric: 'favorites', goal: 10, format: 'count' },
  { id: 'netplay-one', title: '一起玩', desc: '成功进入一次联机房间', metric: 'netplayRooms', goal: 1, format: 'count' },
  { id: 'streak-7', title: '连续 7 天', desc: '连续 7 天完成每日一局', metric: 'dailyStreak', goal: 7, format: 'count' },
  { id: 'finisher', title: '通关者', desc: '由游戏适配器上报通关（尚未接入）', metric: 'finishedGames', goal: 1, format: 'count' },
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

/** A readable progress value: time in minutes/hours, everything else as count/goal. */
export function achievementValueText(item) {
  const value = Math.max(0, Number(item?.value) || 0)
  if (item?.format === 'time') {
    const minutes = Math.round(value / 60000)
    return minutes >= 60 ? `${(minutes / 60).toFixed(1)} 小时` : `${minutes} 分钟`
  }
  return `${Math.min(value, item?.goal || 0)}/${item?.goal || 0}`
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