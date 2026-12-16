import { Button, Toast } from 'antd-mobile'
import { useEffect, useMemo, useState } from 'react'
import { fetchRecent } from '../cloud.js'
import { buildStatsCard, saveShareCard } from '../share-card.js'
import { createSaveLibraryCatalog } from '../runtime/save-adapters.js'
import { SurfaceCard } from './SurfaceCard.js'
import { Text } from './Text.js'
import { StateView } from './StateView.js'
import './settings-page.css'

const PLATFORM_LABEL = { j2me: 'Java', flash: 'Flash', maopao: '冒泡', html5: 'HTML5', libretro: '经典主机' }
const PLATFORM_ORDER = ['j2me', 'maopao', 'flash', 'html5', 'libretro']

/** Real, local-only play counts and save counts. No invented playtime: the browser stores opens, not durations. */
export function StatsPage() {
  const [plays, setPlays] = useState(null)
  const [rows, setRows] = useState(null)
  const [sharing, setSharing] = useState(false)
  useEffect(() => {
    let alive = true
    fetchRecent(Infinity).then((list) => { if (alive) setPlays(list || []) }).catch(() => { if (alive) setPlays([]) })
    createSaveLibraryCatalog().list().then((list) => { if (alive) setRows(list || []) }).catch(() => { if (alive) setRows([]) })
    return () => { alive = false }
  }, [])

  const summary = useMemo(() => {
    const list = plays || []
    const opens = list.reduce((sum, item) => sum + (Number(item.count) || 1), 0)
    const byPlatform = new Map()
    for (const item of list) {
      const key = item.kind === 'local-revival' ? 'maopao' : item.kind
      byPlatform.set(key, (byPlatform.get(key) || 0) + (Number(item.count) || 1))
    }
    const top = list.slice().sort((a, b) => (b.count || 1) - (a.count || 1)).slice(0, 5)
    return { opens, unique: list.length, byPlatform, top }
  }, [plays])

  const saves = rows || []
  const savePlatforms = new Set(saves.map((row) => row.platform))
  const empty = summary.opens === 0 && saves.length === 0
  if (plays === null || rows === null) return <StateView state="loading" title="正在统计" />
  return <div className="settingsPage bplusStatsPage">
    {empty && <StateView state="empty" title="还没有可统计的数据" description="玩一局游戏后，打开次数、平台分布和排行会出现在这里。" />}
    {!empty && <SurfaceCard padding="md">
      <Text as="h2" size="title">本机游玩概览</Text>
      <div className="bplusProfileStats">
        <div><b>{summary.opens}</b><span>打开次数</span></div>
        <div><b>{summary.unique}</b><span>玩过的游戏</span></div>
        <div><b>{saves.length}</b><span>存档</span></div>
      </div>
      <Text size="meta" tone="muted">只统计这台设备上的打开次数与存档，不上传；不估算游玩时长。</Text>
      <div className="settingsChips">
        <Button size="small" color="primary" loading={sharing} onClick={async () => {
          setSharing(true)
          const ok = await saveShareCard(buildStatsCard({ ...summary, saves: saves.length }), 'xiaochao-stats.png')
          setSharing(false)
          Toast.show({ content: ok ? '分享卡已保存为图片' : '无法生成分享卡，请检查浏览器下载权限' })
        }}>保存分享卡</Button>
      </div>
    </SurfaceCard>}

    {!empty && <SurfaceCard padding="md">
      <Text as="h3" size="heading">平台分布</Text>
      {summary.opens === 0 ? <Text size="meta" tone="muted">玩过的游戏会按平台出现在这里。</Text> : PLATFORM_ORDER.filter((id) => summary.byPlatform.has(id)).map((id) => {
        const count = summary.byPlatform.get(id)
        return <div className="statsBarRow" key={id}>
          <span>{PLATFORM_LABEL[id] || id}</span>
          <span className="statsBarTrack"><i style={{ width: `${Math.max(6, Math.round((count / summary.opens) * 100))}%` }} /></span>
          <b>{count}</b>
        </div>
      })}
      <Text size="meta" tone="muted">存档覆盖 {savePlatforms.size} 个平台 · {saves.length} 个槽位</Text>
    </SurfaceCard>}

    {!empty && <SurfaceCard padding="none">
      <div className="bplusSectionHead"><h3>最常玩</h3></div>
      {summary.top.length ? summary.top.map((item) => <div className="statsTopRow" key={`${item.kind}:${item.file}`}>
        <span className={`bplusRecentArt tone-teal`} aria-hidden="true">{Array.from(String(item.name || '游'))[0]}</span>
        <span><b>{item.name}</b><small>{PLATFORM_LABEL[item.kind] || item.kind}</small></span>
        <b>{item.count || 1} 次</b>
      </div>) : <Text size="meta" tone="muted" className="statsEmpty">玩过之后这里会有排行。</Text>}
    </SurfaceCard>}
  </div>
}
