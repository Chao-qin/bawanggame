import { Button, Toast } from 'antd-mobile'
import { useEffect, useMemo, useState } from 'react'
import { buildAnnualReport, ANNUAL_LIMITS } from '../annual.js'
import { fetchRecent } from '../cloud.js'
import { createSaveLibraryCatalog } from '../runtime/save-adapters.js'
import { flashSaveStamp } from '../runtime/flash-saves.js'
import { buildAnnualCard, saveShareCard } from '../share-card.js'
import { Chip } from './Chip.js'
import { StateView } from './StateView.js'
import { SurfaceCard } from './SurfaceCard.js'
import { Text } from './Text.js'
import './settings-page.css'

const PLATFORM_LABEL = { j2me: 'Java', flash: 'Flash', maopao: '冒泡', html5: '网页', libretro: '经典主机' }

/** L1 年报: what this device's real play ledger says about a year, including the parts it cannot say. */
export function AnnualPage() {
  const [plays, setPlays] = useState(null)
  const [rows, setRows] = useState(null)
  const [year, setYear] = useState(() => new Date().getFullYear())
  const [sharing, setSharing] = useState(false)
  useEffect(() => {
    let alive = true
    fetchRecent(Infinity).then((list) => { if (alive) setPlays(list || []) }).catch(() => { if (alive) setPlays([]) })
    createSaveLibraryCatalog().list().then((list) => { if (alive) setRows(list || []) }).catch(() => { if (alive) setRows([]) })
    return () => { alive = false }
  }, [])
  const years = useMemo(() => {
    const found = new Set((plays || []).map((item) => new Date(Number(item.created_at) || 0).getFullYear()).filter((value) => value > 2000))
    found.add(new Date().getFullYear())
    return [...found].sort((a, b) => b - a)
  }, [plays])
  const report = useMemo(() => buildAnnualReport(plays || [], rows || [], year), [plays, rows, year])

  if (plays === null || rows === null) return <StateView state="loading" title="正在整理年报" />
  return <div className="settingsPage bplusAnnual">
    <SurfaceCard padding="md" className="annualHero">
      <Text size="label" tone="accent">年度报告</Text>
      <h2>{year}</h2>
      <Text size="meta" tone="muted">来自这台设备的真实游玩记录，不上传，不估算时长。</Text>
      <div className="annualStats">
        <div><b>{report.opens}</b><span>打开次数</span></div>
        <div><b>{report.unique}</b><span>玩过的游戏</span></div>
        <div><b>{report.saves}</b><span>存档槽</span></div>
      </div>
      <div className="settingsChips">
        <Button size="small" color="primary" loading={sharing} onClick={async () => {
          setSharing(true)
          const ok = await saveShareCard(buildAnnualCard(report), `xiaochao-${year}.png`)
          setSharing(false)
          Toast.show({ content: ok ? '分享卡已保存为图片' : '无法生成分享卡，请检查浏览器下载权限' })
        }}>保存分享卡</Button>
      </div>
    </SurfaceCard>

    <div className="settingsChips">
      {years.map((value) => <Chip key={value} selected={value === year} onClick={() => setYear(value)}>{value} 年</Chip>)}
    </div>

    {report.empty ? <StateView state="empty" title="还没有可回顾的游玩记录" description="打开一款游戏之后，这里会按真实次数与存档生成报告。" /> : <>
      <SurfaceCard padding="md">
        <Text as="h3" size="heading">平台分布</Text>
        {report.platforms.map(({ kind, count }) => <div className="statsBarRow" key={kind}>
          <span>{PLATFORM_LABEL[kind] || kind}</span>
          <span className="statsBarTrack"><i style={{ width: `${Math.max(6, Math.round((count / Math.max(1, report.opens)) * 100))}%` }} /></span>
          <b>{count}</b>
        </div>)}
        <Text size="meta" tone="muted">存档覆盖 {report.savePlatforms} 个平台 · {report.saves} 个槽位</Text>
      </SurfaceCard>

      <SurfaceCard padding="none">
        <div className="bplusSectionHead"><h3>今年最常玩</h3></div>
        {report.top.map((item, index) => <div className="statsTopRow" key={`${item.kind}:${item.name}`}>
          <span className={`bplusRecentArt tone-${['teal', 'coral', 'violet', 'lime', 'rose'][index % 5]}`} aria-hidden="true">{Array.from(String(item.name || '游'))[0]}</span>
          <span><b>{item.name}</b><small>{PLATFORM_LABEL[item.kind] || item.kind}</small></span>
          <b>{item.count} 次</b>
        </div>)}
      </SurfaceCard>

      <SurfaceCard padding="md">
        <Text as="h3" size="heading">报告的边界</Text>
        <Text size="meta" tone="muted">{ANNUAL_LIMITS}</Text>
        {report.latestAt > 0 && <Text size="meta" tone="muted">最近一次记录：{flashSaveStamp(report.latestAt)}</Text>}
      </SurfaceCard>
    </>}
  </div>
}