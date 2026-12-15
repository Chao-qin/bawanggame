import { Button } from 'antd-mobile'
import { useEffect, useState } from 'react'
import { createSaveLibraryCatalog } from '../runtime/save-adapters.js'
import { cloudBackupAvailable } from '../cloud-backup.js'
import { isEmbeddedHost } from '../online.js'
import { flashSaveStamp } from '../runtime/flash-saves.js'
import { APK_DOWNLOAD_URL } from '../updates.js'
import { ListRow } from './ListRow.js'
import { StateView } from './StateView.js'
import { SurfaceCard } from './SurfaceCard.js'
import { Text } from './Text.js'
import './settings-page.css'

const platformLabel = { j2me: 'Java', flash: 'Flash', mrp: '冒泡', html5: 'HTML5', libretro: '经典主机' }
const deviceLabel = () => (globalThis.matchMedia?.('(pointer: coarse)').matches ? '本机手机浏览器' : '本机桌面浏览器')
const canDownloadApp = () => !(globalThis.matchMedia?.('(display-mode: standalone)').matches || globalThis.navigator?.standalone === true) && !isEmbeddedHost()

/** L1 我的 / 设备: local-only profile, the device and its save footprint. No account sync yet. */
export function ProfilePage({ onOpenSaves, onOpenSettings, onOpenDevice, onOpenBackup, onOpenDownloads, onOpenKeyboard, onOpenNotices, onOpenNetplay, onOpenFlashRoom }) {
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
  const used = storage ? Math.max(0, Math.round(storage.usage / 1024 / 1024)) : null
  return <div className="settingsPage bplusProfile">
    <SurfaceCard className="bplusProfileCard" padding="md">
      <div className="bplusProfileTop">
        <span className="bplusAvatar" aria-hidden="true">游</span>
        <span className="bplusProfileName"><Text as="strong" size="title">游客玩家</Text><Text size="meta" tone="muted">本机 · 无需登录</Text></span>
        <span className="bplusSyncBadge">{cloudBackupAvailable() ? '同步码可用' : '仅本机'}</span>
      </div>
      <div className="bplusProfileStats">
        <div><b>{rows === null ? '—' : rows.length}</b><span>存档</span></div>
        <div><b>{rows === null ? '—' : Object.keys(counts).length}</b><span>平台</span></div>
        <div><b>{used === null ? '—' : `${used} MB`}</b><span>本机已用</span></div>
      </div>
    </SurfaceCard>

    <SurfaceCard padding="none">
      <ListRow title="存档" meta={rows === null ? '读取中…' : `${rows.length} 槽`} subtitle={latest ? `最近：${latest.gameName} · ${latest.slot} · ${flashSaveStamp(latest.at)}` : '还没有存档'} actions={<Button size="small" fill="outline" onClick={onOpenSaves}>打开</Button>} />
      <ListRow title="本机存档分布" subtitle={rows === null ? '读取中…' : Object.entries(counts).map(([platform, count]) => `${platformLabel[platform] || platform} ${count}`).join(' · ') || '—'} />
      <ListRow title="下载中心" subtitle="安装与下载任务" actions={<Button size="small" fill="outline" onClick={onOpenDownloads}>打开</Button>} />
      <ListRow title="按键与手柄" subtitle="屏幕键盘、键位方案与实体手柄" actions={<Button size="small" fill="outline" onClick={onOpenKeyboard}>打开</Button>} />
      <ListRow title="设置" subtitle="主题、材质、默认键盘" actions={<Button size="small" fill="outline" onClick={onOpenSettings}>打开</Button>} />
    </SurfaceCard>

    <SurfaceCard padding="none">
      <ListRow title="联机大厅" subtitle="和好友一起玩 Java / Flash 游戏" actions={<Button size="small" fill="outline" onClick={onOpenNetplay}>打开</Button>} />
      <ListRow title="Flash 共享" subtitle="共享控制同一个 Flash 游戏" actions={<Button size="small" fill="outline" onClick={onOpenFlashRoom}>打开</Button>} />
    </SurfaceCard>

    <SurfaceCard padding="none">
      <ListRow title="此设备" subtitle={deviceLabel()} meta="本机" actions={<Button size="small" fill="outline" onClick={onOpenDevice}>详情</Button>} />
      <ListRow title="存储" subtitle={storage ? `已用 ${Math.round(storage.usage / 1024 / 1024)} MB / 可用 ${Math.round(storage.quota / 1024 / 1024)} MB` : '读取中…'} meta="本机" />
      {cloudBackupAvailable() && <ListRow title="云备份" subtitle="用同步码在设备之间取回存档" actions={<Button size="small" fill="outline" onClick={onOpenBackup}>打开</Button>} />}
      <ListRow title="公告" subtitle="维护与版本通知" actions={<Button size="small" fill="outline" onClick={onOpenNotices}>打开</Button>} />
      {canDownloadApp() && <ListRow title="下载手机 App" subtitle="安装安卓包，离线也能玩" actions={<Button size="small" color="primary" onClick={() => window.open(APK_DOWNLOAD_URL, '_blank', 'noopener')}>下载</Button>} />}
    </SurfaceCard>

    {error && <StateView state="error" title="读取失败" description={error} />}
  </div>
}