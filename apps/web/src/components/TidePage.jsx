import { useEffect, useMemo, useState } from 'react'
import { readUnlocks } from '../achievements.js'
import { fetchRecent } from '../cloud.js'
import { dailyCompletedDays } from '../daily.js'
import { createSaveLibraryCatalog } from '../runtime/save-adapters.js'
import { nextSticker, stickersFor, tideBreakdown, tideScore } from '../tide.js'
import { readWeeklyDone } from '../weekly-challenge.js'
import { StateView } from './StateView.js'
import { SurfaceCard } from './SurfaceCard.js'
import { Text } from './Text.js'
import './settings-page.css'

/** L1 潮汐值: a decorative score derived from real activity, with its rules and sticker thresholds in the open. */
export function TidePage() {
  const [plays, setPlays] = useState(null)
  const [rows, setRows] = useState(null)
  useEffect(() => {
    let alive = true
    fetchRecent(Infinity).then((list) => { if (alive) setPlays(list || []) }).catch(() => { if (alive) setPlays([]) })
    createSaveLibraryCatalog().list().then((list) => { if (alive) setRows(list || []) }).catch(() => { if (alive) setRows([]) })
    return () => { alive = false }
  }, [])
  const stats = useMemo(() => ({
    opens: (plays || []).reduce((sum, item) => sum + (Number(item.count) || 1), 0),
    saves: (rows || []).length,
    achievements: Object.keys(readUnlocks()).length,
    weeks: Object.keys(readWeeklyDone()).length,
    daily: dailyCompletedDays(),
  }), [plays, rows])
  const score = tideScore(stats)
  const breakdown = tideBreakdown(stats)
  const stickers = stickersFor(score)
  const next = nextSticker(score)
  if (plays === null || rows === null) return <StateView state="loading" title="正在计算潮汐值" />
  return <div className="settingsPage">
    <SurfaceCard padding="md" className="tideHero">
      <Text size="label" tone="accent">潮汐值</Text>
      <div className="tideScore"><b>{score}</b><span>点</span></div>
      <Text size="meta" tone="muted">只由这台设备上的真实记录换算，不能充值、不能购买，也不影响游戏与存档。</Text>
      {next && <Text size="meta" tone="muted">再得 {next.at - score} 点解锁「{next.label}」</Text>}
    </SurfaceCard>

    <SurfaceCard padding="md">
      <Text as="h3" size="heading">怎么算</Text>
      {breakdown.map((rule) => <div className="tideRule" key={rule.id}>
        <span>{rule.label} · {rule.count} {rule.unit}</span>
        <b>{rule.count} × {rule.points} = {rule.total}</b>
      </div>)}
      <Text size="meta" tone="muted">打开次数取本机游玩记录，存档取存档中心的槽位，成就与每周挑战取已记录的结果。</Text>
    </SurfaceCard>

    <SurfaceCard padding="md">
      <Text as="h3" size="heading">贴纸</Text>
      <Text size="meta" tone="muted">达到阈值自动点亮；全部免费，没有抽奖或付费。</Text>
      <div className="tideStickers">
        {stickers.map((sticker) => <div className={`tideSticker${sticker.unlocked ? ' isUnlocked' : ''}`} key={sticker.id}>
          <span aria-hidden="true">{sticker.unlocked ? sticker.glyph : '?'}</span>
          <b>{sticker.label}</b>
          <small>{sticker.at} 点</small>
        </div>)}
      </div>
    </SurfaceCard>
  </div>
}