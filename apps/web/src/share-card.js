// Share cards are rendered on this device from real numbers; no server image, no third-party sharing script.
export const CARD_WIDTH = 1080
export const CARD_HEIGHT = 1350

const short = (value, max = 22) => {
  const text = String(value ?? '')
  return Array.from(text).length > max ? `${Array.from(text).slice(0, max - 1).join('')}…` : text
}

export function buildAnnualCard(report) {
  const top = (report?.top || []).slice(0, 3).map((item) => `${item.name} · ${item.count} 次`)
  return {
    eyebrow: '年度报告',
    title: `${report?.year || new Date().getFullYear()}`,
    subtitle: report?.empty ? '今年还没有打开过游戏' : `这一年打开了 ${report?.opens || 0} 次游戏`,
    stats: [
      { value: String(report?.opens || 0), label: '打开次数' },
      { value: String(report?.unique || 0), label: '玩过的游戏' },
      { value: String(report?.saves || 0), label: '存档槽' },
    ],
    lines: top,
    footnote: '来自这台设备的真实记录 · 不估算时长',
  }
}

export function buildStatsCard(summary) {
  return {
    eyebrow: '本机统计',
    title: '我的游戏足迹',
    subtitle: `玩过 ${summary?.unique || 0} 款游戏`,
    stats: [
      { value: String(summary?.opens || 0), label: '打开次数' },
      { value: String(summary?.unique || 0), label: '玩过的游戏' },
      { value: String(summary?.saves || 0), label: '存档槽' },
    ],
    lines: (summary?.top || []).slice(0, 3).map((item) => `${item.name} · ${item.count || 1} 次`),
    footnote: '来自本机的真实记录 · 不上传',
  }
}

export function buildDailyCard({ date = '', game, streak = 0, completed = false } = {}) {
  return {
    eyebrow: '每日一局',
    title: game?.name || '今天先逛逛游戏库',
    subtitle: completed ? `今日完成 · 连续 ${streak} 天` : '打开游戏，玩满 10 分钟就算完成',
    stats: [{ value: String(streak || 0), label: '连续天数' }],
    lines: [date, game?.kind ? String(game.kind) : ''].filter(Boolean),
    footnote: '来自这台设备的真实记录 · 不估算时长',
  }
}

export function buildWeeklyCard(challenge) {
  return {
    eyebrow: '每周挑战',
    title: challenge?.title || '本周挑战',
    subtitle: challenge?.desc || '',
    stats: [{ value: `${Math.min(challenge?.value || 0, challenge?.goal || 1)}/${challenge?.goal || 1}`, label: '进度' }],
    lines: challenge?.reached ? ['本周已完成'] : ['还差一点，继续'],
    footnote: challenge?.key ? `${challenge.key} · 来自本机真实记录` : '来自本机真实记录',
  }
}

const rounded = (ctx, x, y, width, height, radius) => {
  if (typeof ctx.roundRect === 'function') { ctx.beginPath(); ctx.roundRect(x, y, width, height, radius); return }
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + width, y, x + width, y + height, radius)
  ctx.arcTo(x + width, y + height, x, y + height, radius)
  ctx.arcTo(x, y + height, x, y, radius)
  ctx.arcTo(x, y, x + width, y, radius)
  ctx.closePath()
}

/** Draws one card into a 2D context. Kept separate from the DOM so the layout can be checked without downloading. */
export function drawShareCard(ctx, card, { width = CARD_WIDTH, height = CARD_HEIGHT } = {}) {
  ctx.save()
  ctx.clearRect(0, 0, width, height)
  const gradient = ctx.createLinearGradient(0, 0, width, height)
  gradient.addColorStop(0, '#062f33')
  gradient.addColorStop(0.6, '#083f42')
  gradient.addColorStop(1, '#041d23')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = 'rgba(47, 224, 194, 0.16)'
  ctx.beginPath()
  ctx.arc(width - 60, 120, 260, 0, Math.PI * 2)
  ctx.fill()

  const pad = 84
  ctx.fillStyle = '#8ff5e0'
  ctx.font = '600 30px "PingFang SC", "Noto Sans SC", system-ui, sans-serif'
  ctx.fillText('小潮霸王 · 老游戏，正当潮', pad, 130)

  ctx.fillStyle = 'rgba(234, 255, 249, 0.7)'
  ctx.font = '500 26px "PingFang SC", "Noto Sans SC", system-ui, sans-serif'
  ctx.fillText(card.eyebrow || '', pad, 230)

  ctx.fillStyle = '#f4fffc'
  ctx.font = '800 132px "PingFang SC", "Noto Sans SC", system-ui, sans-serif'
  ctx.fillText(short(card.title, 10), pad, 360)
  ctx.font = '500 34px "PingFang SC", "Noto Sans SC", system-ui, sans-serif'
  ctx.fillStyle = 'rgba(234, 255, 249, 0.82)'
  ctx.fillText(short(card.subtitle, 24), pad, 425)

  const stats = card.stats || []
  const boxWidth = stats.length ? Math.min(300, (width - pad * 2 - 24 * (stats.length - 1)) / stats.length) : 0
  stats.forEach((stat, index) => {
    const x = pad + index * (boxWidth + 24)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.07)'
    rounded(ctx, x, 500, boxWidth, 200, 28)
    ctx.fill()
    ctx.fillStyle = '#2fe0c2'
    ctx.font = '800 64px "PingFang SC", "Noto Sans SC", system-ui, sans-serif'
    ctx.fillText(short(stat.value, 6), x + 28, 585)
    ctx.fillStyle = 'rgba(234, 255, 249, 0.7)'
    ctx.font = '500 26px "PingFang SC", "Noto Sans SC", system-ui, sans-serif'
    ctx.fillText(short(stat.label, 8), x + 28, 640)
  })

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(pad, 790)
  ctx.lineTo(width - pad, 790)
  ctx.stroke()

  ctx.fillStyle = '#f4fffc'
  ctx.font = '700 38px "PingFang SC", "Noto Sans SC", system-ui, sans-serif'
  ctx.fillText('最常玩', pad, 870)
  ctx.font = '500 34px "PingFang SC", "Noto Sans SC", system-ui, sans-serif'
  ;(card.lines || []).slice(0, 3).forEach((line, index) => {
    ctx.fillStyle = index === 0 ? '#8ff5e0' : 'rgba(234, 255, 249, 0.82)'
    ctx.fillText(short(line, 24), pad, 950 + index * 64)
  })

  ctx.fillStyle = 'rgba(234, 255, 249, 0.55)'
  ctx.font = '500 26px "PingFang SC", "Noto Sans SC", system-ui, sans-serif'
  ctx.fillText(short(card.footnote, 30), pad, height - 96)
  ctx.restore()
  return ctx
}

/** Renders and downloads a PNG; returns false when the browser cannot make one instead of pretending it worked. */
export async function saveShareCard(card, filename = 'xiaochao-card.png') {
  try {
    const canvas = document.createElement('canvas')
    canvas.width = CARD_WIDTH
    canvas.height = CARD_HEIGHT
    const ctx = canvas.getContext('2d')
    if (!ctx) return false
    drawShareCard(ctx, card)
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) return false
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
    return true
  } catch { return false }
}