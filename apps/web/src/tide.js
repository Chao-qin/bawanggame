// 潮汐值 is decoration, not currency: it is derived from things the player really did, with the rules shown in the UI.
export const TIDE_RULES = [
  { id: 'opens', label: '打开游戏', unit: '次', points: 1 },
  { id: 'saves', label: '存档槽', unit: '个', points: 2 },
  { id: 'achievements', label: '解锁成就', unit: '个', points: 3 },
  { id: 'weeks', label: '完成每周挑战', unit: '周', points: 5 },
  { id: 'daily', label: '完成每日一局', unit: '天', points: 1 },
]

export const STICKERS = [
  { id: 'shell', label: '小贝壳', glyph: '◍', at: 10 },
  { id: 'wave', label: '浪花', glyph: '≈', at: 30 },
  { id: 'fish', label: '潮仔的朋友', glyph: '◔', at: 60 },
  { id: 'whale', label: '小鲸', glyph: '◒', at: 100 },
  { id: 'crown', label: '潮头', glyph: '♛', at: 150 },
]

export function tideBreakdown(stats = {}) {
  return TIDE_RULES.map((rule) => {
    const count = Math.max(0, Number(stats[rule.id]) || 0)
    return { ...rule, count, total: count * rule.points }
  })
}

export function tideScore(stats = {}) {
  return tideBreakdown(stats).reduce((sum, rule) => sum + rule.total, 0)
}

export function stickersFor(score = 0) {
  return STICKERS.map((sticker) => ({ ...sticker, unlocked: Number(score) >= sticker.at }))
}

export function nextSticker(score = 0) {
  return STICKERS.find((sticker) => Number(score) < sticker.at) || null
}