// The annual report is derived, not stored: totals, platforms and the most-opened games, plus what the local record
// cannot answer (a per-month curve) so the page never invents one.
const PLATFORM_OF = (kind) => (kind === 'local-revival' ? 'maopao' : kind)

export function buildAnnualReport(plays = [], saves = [], year = new Date().getFullYear()) {
  const list = (plays || []).filter((item) => item && typeof item === 'object')
  const inYear = list.filter((item) => new Date(Number(item.created_at) || 0).getFullYear() === year)
  const opens = list.reduce((sum, item) => sum + (Number(item.count) || 1), 0)
  const platforms = new Map()
  for (const item of list) {
    const key = PLATFORM_OF(item.kind)
    platforms.set(key, (platforms.get(key) || 0) + (Number(item.count) || 1))
  }
  const top = list.slice()
    .sort((a, b) => (Number(b.count) || 1) - (Number(a.count) || 1))
    .slice(0, 5)
    .map((item) => ({ name: item.name || item.file, kind: item.kind, count: Number(item.count) || 1 }))
  const stamps = list.map((item) => Number(item.created_at) || 0).filter(Boolean)
  return {
    year,
    opens,
    unique: list.length,
    yearUnique: inYear.length,
    saves: (saves || []).length,
    savePlatforms: new Set((saves || []).map((row) => row.platform)).size,
    platforms: [...platforms.entries()].sort((a, b) => b[1] - a[1]).map(([kind, count]) => ({ kind, count })),
    top,
    latestAt: stamps.length ? Math.max(...stamps) : 0,
    empty: list.length === 0,
  }
}

/** How complete the numbers are, said plainly: the browser keeps a count per game, not a dated event log. */
export const ANNUAL_LIMITS = '本机只保留每款游戏的最近一次打开与累计次数，不保留逐次时间，因此这里不绘制月度曲线，也不估算游玩时长。'