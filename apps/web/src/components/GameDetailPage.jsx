import { Button } from 'antd-mobile'
import { useEffect, useState } from 'react'
import { createSaveLibraryCatalog } from '../runtime/save-adapters.js'
import { flashSaveStamp } from '../runtime/flash-saves.js'
import { ListRow } from './ListRow.js'
import { StateView } from './StateView.js'
import { SurfaceCard } from './SurfaceCard.js'
import { Text } from './Text.js'
import './settings-page.css'

const PLATFORM_LABEL = { j2me: 'Java', flash: 'Flash', mrp: '冒泡', html5: 'HTML5', libretro: '经典主机' }
const bytesText = (bytes) => {
  if (!bytes) return '—'
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** L2 游戏详情: one game's slots, newest first, with links into the save timeline. */
export function GameDetailPage({ platform, gameKey, onOpenSaves }) {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const valid = Boolean(platform && gameKey)
  useEffect(() => {
    let alive = true
    if (!valid) { setRows([]); return () => { alive = false } }
    createSaveLibraryCatalog().list({ platform, gameKey })
      .then((list) => { if (alive) setRows(list) })
      .catch((why) => { if (alive) { setRows([]); setError(why?.message || '无法读取存档') } })
    return () => { alive = false }
  }, [platform, gameKey, valid])
  const name = rows?.[0]?.gameName || gameKey
  const newest = rows?.[0]
  const bytes = (rows || []).reduce((total, row) => total + (Number(row.bytes) || 0), 0)
  if (!valid) return <div className="settingsPage"><StateView state="error" title="游戏链接不完整" description="这个地址没有平台和游戏标识，请从存档中心重新进入。" /></div>
  return <div className="settingsPage">
    <SurfaceCard padding="md">
      <Text size="label" tone="accent">{PLATFORM_LABEL[platform] || platform}</Text>
      <Text as="h2" size="title">{name}</Text>
      <Text size="meta" tone="muted">{rows === null ? '读取中…' : `${rows.length} 个存档槽 · ${bytesText(bytes)}${newest ? ` · 最近 ${flashSaveStamp(newest.at)}` : ''}`}</Text>
      <div className="settingsChips">
        <Button size="small" color="primary" onClick={onOpenSaves}>打开存档中心</Button>
      </div>
    </SurfaceCard>

    {error && <StateView state="error" title="读取失败" description={error} />}
    {rows !== null && rows.length === 0 && <StateView state="empty" title="还没有这个游戏的存档" description="在游戏里保存一次进度，槽位就会出现在这里。" />}
    {rows !== null && rows.length > 0 && <SurfaceCard padding="none">
      {rows.map((row) => <ListRow key={`${row.platform}:${row.id}`} title={row.slot}
        subtitle={`${flashSaveStamp(row.at)}${row.kind === 'auto' ? ' · 自动备份' : ''} · ${bytesText(row.bytes)}`}
        meta={`${row.fileCount || 1} 个文件`}
        actions={<Button size="mini" fill="outline" onClick={() => { window.location.hash = `#/saves/${row.platform}/${encodeURIComponent(row.gameKey)}/${encodeURIComponent(row.slot)}` }}>查看</Button>} />)}
    </SurfaceCard>}
  </div>
}