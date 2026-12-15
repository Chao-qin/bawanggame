import { Button } from 'antd-mobile'
import { useEffect, useState } from 'react'
import { createSaveLibraryCatalog } from '../runtime/save-adapters.js'
import { cloudBackupAvailable } from '../cloud-backup.js'
import { isEmbeddedHost } from '../online.js'
import { flashSaveStamp } from '../runtime/flash-saves.js'
import { APK_DOWNLOAD_URL } from '../updates.js'
import { initialOf, readProfile } from '../profile.js'
import { ACHIEVEMENTS, unlockedCount } from '../achievements.js'
import { ListRow } from './ListRow.js'
import { StateView } from './StateView.js'
import { SurfaceCard } from './SurfaceCard.js'
import { Text } from './Text.js'
import './settings-page.css'

const platformLabel = { j2me: 'Java', flash: 'Flash', mrp: '冒泡', html5: 'HTML5', libretro: '经典主机' }
const deviceLabel = () => (globalThis.matchMedia?.('(pointer: coarse)').matches ? '本机手机浏览器' : '本机桌面浏览器')
const canDownloadApp = () => !(globalThis.matchMedia?.('(display-mode: standalone)').matches || globalThis.navigator?.standalone === true) && !isEmbeddedHost()

/** L1 我的 / 设备: local-only profile, the device and its save footprint. No account sync yet. */
export function ProfilePage({ onOpenSaves, onOpenSettings, onOpenDevice, onOpenBackup, onOpenDownloads, onOpenKeyboard, onOpenNotices, onOpenNetplay, onOpenFlashRoom, onOpenStats, onEditProfile, onOpenAbout, onOpenPrivacy, onOpenFavorites, onOpenAchievements, onOpenAnnual, onOpenCollections, onOpenTide }) {
  const [rows, setRows] = useState(null)
  const [storage, setStorage] = useState(null)
  const [error, setError] = useState('')
  const profile = readProfile()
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
    <div className="bplusPageHead"><div><Text size="label" tone="accent">玩家</Text><Text as="h1" size="display">我的</Text></div></div>
    <SurfaceCard className="bplusProfileCard" padding="md">
      <div className="bplusProfileTop">
        <span className={`bplusAvatar tone-${profile.avatar}`} aria-hidden="true">{initialOf(profile.name)}</span>
        <span className="bplusProfileName"><Text as="strong" size="title">{profile.name}</Text><Text size="meta" tone="muted">本机 · 无需登录</Text></span>
        <span className="bplusSyncBadge">{cloudBackupAvailable() ? '同步码可用' : '仅本机'}</span>
      </div>
      <div className="settingsChips bplusProfileActions">
        <Button size="small" fill="outline" onClick={onEditProfile}>编辑资料</Button>
      </div>
      <div className="bplusProfileStats">
        <div><b>{rows === null ? '—' : rows.length}</b><span>存档</span></div>
        <div><b>{rows === null ? '—' : Object.keys(counts).length}</b><span>平台</span></div>
        <div><b>{used === null ? '—' : `${used} MB`}</b><span>本机已用</span></div>
      </div>
    </SurfaceCard>

    {cloudBackupAvailable() && <SurfaceCard padding="md" className="bplusCloudCard">
      <Text size="label" tone="accent">云备份</Text>
      <Text as="h2" size="title">同步码云备份</Text>
      <Text size="meta" tone="muted">生成一个同步码，换设备输入即可取回存档；最近 3 份，90 天有效。</Text>
      <Button color="primary" onClick={onOpenBackup}>打开备份与恢复</Button>
    </SurfaceCard>}

    <SurfaceCard padding="none">
      <ListRow title="存档" meta={rows === null ? '读取中…' : `${rows.length} 槽`} subtitle={latest ? `最近：${latest.gameName} · ${latest.slot} · ${flashSaveStamp(latest.at)}` : '还没有存档'} actions={<Button size="small" fill="none" className="bplusRowChevron" aria-label="打开存档" onClick={onOpenSaves}>›</Button>} />
      <ListRow title="本机存档分布" subtitle={rows === null ? '读取中…' : Object.entries(counts).map(([platform, count]) => `${platformLabel[platform] || platform} ${count}`).join(' · ') || '—'} />
      <ListRow title="下载中心" subtitle="安装与下载任务" actions={<Button size="small" fill="none" className="bplusRowChevron" aria-label="打开下载中心" onClick={onOpenDownloads}>›</Button>} />
      <ListRow title="按键与手柄" subtitle="屏幕键盘、键位方案与实体手柄" actions={<Button size="small" fill="none" className="bplusRowChevron" aria-label="打开按键与手柄" onClick={onOpenKeyboard}>›</Button>} />
      <ListRow title="潮汐值与贴纸" subtitle="游玩获得的装饰积分" actions={<Button size="small" fill="none" className="bplusRowChevron" aria-label="打开潮汐值" onClick={onOpenTide}>›</Button>} />
      <ListRow title="成就" subtitle={`已解锁 ${unlockedCount()} / ${ACHIEVEMENTS.length}`} actions={<Button size="small" fill="none" className="bplusRowChevron" aria-label="打开成就" onClick={onOpenAchievements}>›</Button>} />
      <ListRow title="收藏与想玩" subtitle="本机保存的游戏书签" actions={<Button size="small" fill="none" className="bplusRowChevron" aria-label="打开收藏" onClick={onOpenFavorites}>›</Button>} />
      <ListRow title="合集" subtitle="把游戏分组，例如周末必玩" actions={<Button size="small" fill="none" className="bplusRowChevron" aria-label="打开合集" onClick={onOpenCollections}>›</Button>} />
      <ListRow title="游戏年报" subtitle="按真实记录回顾这一年" actions={<Button size="small" fill="none" className="bplusRowChevron" aria-label="打开游戏年报" onClick={onOpenAnnual}>›</Button>} />
      <ListRow title="游戏统计" subtitle="打开次数、平台分布与存档" actions={<Button size="small" fill="none" className="bplusRowChevron" aria-label="打开游戏统计" onClick={onOpenStats}>›</Button>} />
      <ListRow title="设置" subtitle="主题、材质、默认键盘" actions={<Button size="small" fill="none" className="bplusRowChevron" aria-label="打开设置" onClick={onOpenSettings}>›</Button>} />
      <ListRow title="隐私说明" subtitle="本机保存什么、如何清除" actions={<Button size="small" fill="none" className="bplusRowChevron" aria-label="打开隐私说明" onClick={onOpenPrivacy}>›</Button>} />
      <ListRow title="关于小潮霸王" subtitle="版本、构建与开源许可" actions={<Button size="small" fill="none" className="bplusRowChevron" aria-label="打开关于" onClick={onOpenAbout}>›</Button>} />
    </SurfaceCard>

    <SurfaceCard padding="none">
      <ListRow title="联机大厅" subtitle="和好友一起玩 Java / Flash 游戏" actions={<Button size="small" fill="none" className="bplusRowChevron" aria-label="打开联机大厅" onClick={onOpenNetplay}>›</Button>} />
      <ListRow title="Flash 共享" subtitle="共享控制同一个 Flash 游戏" actions={<Button size="small" fill="none" className="bplusRowChevron" aria-label="打开 Flash 共享" onClick={onOpenFlashRoom}>›</Button>} />
    </SurfaceCard>

    <SurfaceCard padding="none">
      <ListRow title="此设备" subtitle={deviceLabel()} meta="本机" actions={<Button size="small" fill="none" className="bplusRowChevron" aria-label="打开设备详情" onClick={onOpenDevice}>›</Button>} />
      <ListRow title="存储" subtitle={storage ? `已用 ${Math.round(storage.usage / 1024 / 1024)} MB / 可用 ${Math.round(storage.quota / 1024 / 1024)} MB` : '读取中…'} meta="本机" />
      <ListRow title="公告" subtitle="维护与版本通知" actions={<Button size="small" fill="none" className="bplusRowChevron" aria-label="打开公告" onClick={onOpenNotices}>›</Button>} />
      {canDownloadApp() && <ListRow title="下载手机 App" subtitle="安装安卓包，离线也能玩" actions={<Button size="small" color="primary" onClick={() => window.open(APK_DOWNLOAD_URL, '_blank', 'noopener')}>下载</Button>} />}
    </SurfaceCard>

    {error && <StateView state="error" title="读取失败" description={error} />}
  </div>
}