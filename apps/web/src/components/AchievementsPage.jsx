import { Button, Toast } from 'antd-mobile'
import { useEffect, useMemo, useState } from 'react'
import { achievementValueText, evaluateAchievements, readUnlocks, recordUnlocks } from '../achievements.js'
import { fetchRecent } from '../cloud.js'
import { listFavorites } from '../favorites.js'
import { dailyStreak } from '../daily.js'
import { netplayRoomCount } from '../netplay-local.js'
import { nightPlaytime, platformPlaytime, totalPlaytime } from '../playtime.js'
import { createSaveLibraryCatalog } from '../runtime/save-adapters.js'
import { flashSaveStamp } from '../runtime/flash-saves.js'
import { StateView } from './StateView.js'
import { SurfaceCard } from './SurfaceCard.js'
import { Text } from './Text.js'
import './settings-page.css'

const PLATFORM_OF = (kind) => (kind === 'local-revival' ? 'maopao' : kind)
const PLATFORMS = ['j2me', 'maopao', 'flash', 'html5', 'libretro']
const percent = (value, goal) => Math.min(100, Math.round((value / Math.max(1, goal)) * 100))

/** L1 成就: a fixed list checked against this device's real opens, saves, platforms, favourites and notes. */
export function AchievementsPage({ onOpenStats }) {
  const [plays, setPlays] = useState(null)
  const [rows, setRows] = useState(null)
  const [unlocks, setUnlocks] = useState(() => readUnlocks())
  useEffect(() => {
    let alive = true
    fetchRecent(Infinity).then((list) => { if (alive) setPlays(list || []) }).catch(() => { if (alive) setPlays([]) })
    createSaveLibraryCatalog().list().then((list) => { if (alive) setRows(list || []) }).catch(() => { if (alive) setRows([]) })
    return () => { alive = false }
  }, [])

  const stats = useMemo(() => ({
    unique: (plays || []).length,
    opens: (plays || []).reduce((sum, item) => sum + (Number(item.count) || 1), 0),
    saves: (rows || []).length,
    platforms: new Set((plays || []).map((item) => PLATFORM_OF(item.kind))).size,
    platforms10: PLATFORMS.filter((kind) => platformPlaytime(kind) + (kind === 'maopao' ? platformPlaytime('local-revival') : 0) >= 10 * 60 * 1000).length,
    playMs: totalPlaytime(),
    nightMs: nightPlaytime(),
    favorites: listFavorites().length,
    netplayRooms: netplayRoomCount(),
    dailyStreak: dailyStreak(),
    finishedGames: 0,
  }), [plays, rows])
  const evaluated = useMemo(() => evaluateAchievements(stats), [stats])
  useEffect(() => {
    if (plays === null || rows === null) return
    const added = recordUnlocks(evaluated)
    if (!added.length) return
    setUnlocks(readUnlocks())
    Toast.show({ content: `解锁成就：${added.map((item) => item.title).join('、')}`, duration: 3000 })
  }, [evaluated, plays, rows])

  if (plays === null || rows === null) return <StateView state="loading" title="正在统计" />
  const done = evaluated.filter((item) => unlocks[item.id]).length
  return <div className="settingsPage">
    <SurfaceCard padding="md">
      <Text size="label" tone="accent">成就</Text>
      <Text as="h2" size="title">本机成就墙</Text>
      <Text size="meta" tone="muted">已解锁 {done} / {evaluated.length}。只根据这台设备上真实发生的打开、时长、存档、收藏、联机与每日完成判定。</Text>
      <div className="settingsChips">
        <Button size="small" fill="outline" onClick={onOpenStats}>查看游戏统计</Button>
      </div>
    </SurfaceCard>

    <SurfaceCard padding="none">
      {evaluated.map((item) => {
        const at = unlocks[item.id]
        return <div className={`achievementRow${at ? ' isUnlocked' : ''}`} key={item.id}>
          <span className="achievementMark" aria-hidden="true">{at ? '✓' : '·'}</span>
          <span className="achievementBody">
            <b>{item.title}</b>
            <small>{item.desc}</small>
            <span className="achievementTrack" role="progressbar" aria-valuemin={0} aria-valuemax={item.goal} aria-valuenow={Math.min(item.value, item.goal)} aria-label={`${item.title}进度`}>
              <i style={{ width: `${percent(item.value, item.goal)}%` }} />
            </span>
          </span>
          <span className="achievementState">{at ? flashSaveStamp(at) : achievementValueText(item)}</span>
        </div>
      })}
    </SurfaceCard>
    <Text size="meta" tone="muted">成就只保存在本机，不会上传，也不影响游戏与存档。</Text>
  </div>
}