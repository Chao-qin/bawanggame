import { Button, Toast } from 'antd-mobile'
import { useEffect, useState } from 'react'
import { fetchRecent } from '../cloud.js'
import { listFavorites } from '../favorites.js'
import { listNotes } from '../notes.js'
import { createSaveLibraryCatalog } from '../runtime/save-adapters.js'
import { evaluateWeekly, recordWeeklyDone, weekEnd, weekStats } from '../weekly-challenge.js'
import { buildWeeklyCard, saveShareCard } from '../share-card.js'
import { Text } from './Text.js'

const remainingText = (now = Date.now()) => {
  const left = Math.max(0, weekEnd(new Date(now)).getTime() - now)
  const days = Math.floor(left / 86400000)
  const hours = Math.floor((left % 86400000) / 3600000)
  return days > 0 ? `还剩 ${days} 天 ${hours} 小时` : `还剩 ${Math.max(1, hours)} 小时`
}

/** One deterministic weekly challenge, judged only by dated local records. */
export function WeeklyChallengeCard() {
  const [data, setData] = useState(null)
  const [done, setDone] = useState(false)
  useEffect(() => {
    let alive = true
    Promise.all([
      fetchRecent(Infinity).catch(() => []),
      createSaveLibraryCatalog().list().catch(() => []),
    ]).then(([plays, saves]) => {
      if (!alive) return
      setData({ plays: plays || [], saves: saves || [], favorites: listFavorites(), notes: listNotes() })
    })
    return () => { alive = false }
  }, [])
  const challenge = data ? evaluateWeekly(new Date(), weekStats(data)) : null
  useEffect(() => {
    if (!challenge?.reached) return
    if (recordWeeklyDone(challenge.key)) Toast.show({ content: `本周挑战完成：${challenge.title}`, duration: 3000 })
    setDone(true)
  }, [challenge?.key, challenge?.reached, challenge?.title])
  if (!challenge) return null
  const percent = Math.min(100, Math.round((challenge.value / Math.max(1, challenge.goal)) * 100))
  return <section className={`bplusWeekly${done ? ' isDone' : ''}`} aria-label="每周挑战">
    <div className="bplusWeeklyTop">
      <Text size="label" tone="accent">每周挑战</Text>
      <Text size="meta" tone="muted">{done ? '本周已完成' : remainingText()}</Text>
    </div>
    <div className="bplusWeeklyMain">
      <span className="bplusWeeklyIcon" aria-hidden="true">{done ? '✓' : '周'}</span>
      <span className="bplusWeeklyText">
        <b>{challenge.title}</b>
        <small>{challenge.desc}</small>
        <span className="bplusWeeklyTrack" role="progressbar" aria-valuemin={0} aria-valuemax={challenge.goal} aria-valuenow={Math.min(challenge.value, challenge.goal)} aria-label="本周挑战进度">
          <i style={{ width: `${percent}%` }} />
        </span>
      </span>
      <b className="bplusWeeklyCount">{Math.min(challenge.value, challenge.goal)}/{challenge.goal}</b>
    </div>
    {done && <div className="bplusWeeklyActions">
      <Button size="mini" fill="outline" onClick={async () => {
        const ok = await saveShareCard(buildWeeklyCard(challenge), `xiaochao-${challenge.key}.png`)
        Toast.show({ content: ok ? '本周卡已保存为图片' : '无法生成分享卡' })
      }}>保存本周卡</Button>
    </div>}
  </section>
}
