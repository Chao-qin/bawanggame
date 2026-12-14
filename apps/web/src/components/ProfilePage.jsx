import { Button } from 'antd-mobile'
import { useEffect, useState } from 'react'
import { createSaveLibraryCatalog } from '../runtime/save-adapters.js'
import { flashSaveStamp } from '../runtime/flash-saves.js'
import { ListRow } from './ListRow.js'
import { StateView } from './StateView.js'
import { SurfaceCard } from './SurfaceCard.js'
import { Text } from './Text.js'
import './settings-page.css'

const platformLabel = { j2me: 'Java', flash: 'Flash', mrp: '冒泡', html5: 'HTML5' }
const deviceLabel = () => (globalThis.matchMedia?.('(pointer: coarse)').matches ? '本机手机浏览器' : '本机桌面浏览器')

/** L1 我的 / 设备: local-only profile, the device and its save footprint. No account sync yet. */
export function ProfilePage({ onOpenSaves, onOpenSettings, onOpenDevice }) {
  const [rows, setRows] = useState(null)
  const [storage, setStorage] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let alive = true
    createSaveLibraryCatalog().list().then((list) => { if (alive) setRows(list) }).catch((why) => { if (alive) { setRows([]); setError(why?.message || '无法读取存档') } })
    navigator.storage?.estimate?.().then((value) => { if (alive) setStorage(value) }).catch(() => {})
    return () => { alive = false }
  }, [])
  const counts = (rows || []).reduce((total, row) => ({ ...total, [row.platform]: (total[row.platform] || 0) + 1 }), {})
  const latest = rows?.[0]
  return <div className="settingsPage">
    <SurfaceCard padding="md">
      <Text size="label" tone="accent">本机玩家</Text>
      <Text as="h2" size="title">游客</Text>
      <Text size="meta" tone="muted">还没有账号系统；收藏、设置和存档都只在这台设备上。</Text>
    </SurfaceCard>

    <SurfaceCard padding="none">
      <ListRow title="存档" meta={rows === null ? '读取中…' : `${rows.length} 槽`} subtitle={latest ? `最近：${latest.gameName} · ${latest.slot} · ${flashSaveStamp(latest.at)}` : '还没有存档'} actions={<Button size="small" fill="outline" onClick={onOpenSaves}>打开</Button>} />
      <ListRow title="本机存档分布" subtitle={rows === null ? '读取中…' : Object.entries(counts).map(([platform, count]) => `${platformLabel[platform] || platform} ${count}`).join(' · ') || '—'} />
      <ListRow title="设置" subtitle="主题、材质、默认键盘" actions={<Button size="small" fill="outline" onClick={onOpenSettings}>打开</Button>} />
    </SurfaceCard>

    <SurfaceCard padding="none">
      <ListRow title="此设备" subtitle={deviceLabel()} meta="本机" actions={<Button size="small" fill="outline" onClick={onOpenDevice}>详情</Button>} />
      <ListRow title="存储" subtitle={storage ? `已用 ${Math.round(storage.usage / 1024 / 1024)} MB / 可用 ${Math.round(storage.quota / 1024 / 1024)} MB` : '读取中…'} meta="未申请云同步" />
      <ListRow title="设备同步" subtitle="V2 账号与设备同步还未接入" meta="后续" />
    </SurfaceCard>

    {error && <StateView state="error" title="读取失败" description={error} />}
  </div>
}