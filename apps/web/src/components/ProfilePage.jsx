import { Button, Toast } from 'antd-mobile'
import { useEffect, useState } from 'react'
import { createSaveLibraryCatalog } from '../runtime/save-adapters.js'
import { cloudBackupAvailable } from '../cloud-backup.js'
import { isEmbeddedHost } from '../online.js'
import { flashSaveStamp } from '../runtime/flash-saves.js'
import { APK_DOWNLOAD_URL } from '../updates.js'
import { readAccount } from '../account.js'
import { readProfile } from '../profile.js'
import { identityMeta, readIdentity } from '../identity.js'
import { copyText } from '../clipboard.js'
import { PlayerAvatar } from './PlayerAvatar.jsx'
import { ACHIEVEMENTS, unlockedCount } from '../achievements.js'
import { ListRow } from './ListRow.js'
import { StateView } from './StateView.js'
import { SurfaceCard } from './SurfaceCard.js'
import { Text } from './Text.js'
import './settings-page.css'

const platformLabel = { j2me: 'Java', flash: 'Flash', mrp: '冒泡', html5: 'HTML5', libretro: '经典主机' }
const deviceLabel = () => (globalThis.matchMedia?.('(pointer: coarse)').matches ? '本机手机浏览器' : '本机桌面浏览器')
const canDownloadApp = () => !(globalThis.matchMedia?.('(display-mode: standalone)').matches || globalThis.navigator?.standalone === true) && !isEmbeddedHost()
const chevron = (label, onClick) => <Button size="small" fill="none" className="bplusRowChevron" aria-label={label} onClick={onClick}>›</Button>

/** L1 我的: local-only profile, then three clear groups — games, sync/devices, app settings. */
export function ProfilePage({ onOpenCircle, onOpenSaves, onOpenSettings, onOpenDevice, onOpenBackup, onOpenDownloads, onOpenKeyboard, onOpenNotices, onOpenNetplay, onOpenFlashRoom, onOpenStats, onEditProfile, onOpenLogin, onOpenAbout, onOpenPrivacy, onOpenFavorites, onOpenAchievements, onOpenAnnual, onOpenCollections, onOpenTide }) {
  const [rows, setRows] = useState(null)
  const [storage, setStorage] = useState(null)
  const [error, setError] = useState('')
  const profile = readProfile()
  const account = readAccount()
  const username = account?.user?.username || ''
  const identity = readIdentity()
  const identityInfo = identityMeta(identity)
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
    <h1 className="uiVisuallyHidden">我的</h1>

    <SurfaceCard className="bplusProfileCard" padding="md">
      <div className="bplusProfileTop">
        <PlayerAvatar id={profile.avatar} size={58} className="bplusAvatarArt" />
        <span className="bplusProfileName"><Text as="strong" size="title">{profile.name}</Text><Text size="meta" tone="muted">{identityInfo.joined} · {account ? (username ? '账号身份' : '账号身份 · 待设置用户名') : '本机身份'}</Text></span>
        <span className="bplusProfileSide">
          <span className="bplusSyncBadge">{cloudBackupAvailable() ? '同步码可用' : '仅本机'}</span>
          <Button size="mini" fill="none" onClick={onEditProfile}>编辑</Button>
        </span>
      </div>
      <div className="bplusIdentityRow">
        <span>{account ? '账号 ID' : '本机 ID'} <b>{identityInfo.shortId}</b></span>
        <button type="button" onClick={async () => {
          try { await copyText(identity.id); Toast.show({ content: account ? '账号 ID 已复制' : '本机 ID 已复制' }) }
          catch { Toast.show({ content: '无法复制' }) }
        }}>复制</button>
        <small>{account ? (username ? `已登录 @${username}，换设备登录同一账号` : '已登录旧账号，去账号页设置用户名和密码') : '未登录：换设备用同步码恢复本机存档'}</small>
      </div>
      <div className="bplusProfileStats">
        <div><b>{rows === null ? '—' : rows.length}</b><span>存档</span></div>
        <div><b>{rows === null ? '—' : Object.keys(counts).length}</b><span>平台</span></div>
        <div><b>{used === null ? '—' : `${used} MB`}</b><span>本机已用</span></div>
      </div>
    </SurfaceCard>

    <Text size="meta" tone="muted" className="bplusGroupLabel">游戏与收藏</Text>
    <SurfaceCard padding="none">
      <ListRow title="游戏圈" subtitle="看大家在玩什么，也发一条" actions={chevron('打开游戏圈', onOpenCircle)} />
      <ListRow title="存档" meta={rows === null ? '读取中…' : `${rows.length} 槽`}
        subtitle={latest ? `最近：${latest.gameName} · ${latest.slot} · ${flashSaveStamp(latest.at)}` : '还没有存档'}
        actions={chevron('打开存档', onOpenSaves)} />
      <ListRow title="收藏与想玩" subtitle="本机保存的游戏书签，点「想玩」加入" actions={chevron('打开收藏', onOpenFavorites)} />
      <ListRow title="合集" subtitle="把游戏分组，例如周末必玩、通关清单" actions={chevron('打开合集', onOpenCollections)} />
      <ListRow title="成就" subtitle={`已解锁 ${unlockedCount()} / ${ACHIEVEMENTS.length}`} actions={chevron('打开成就', onOpenAchievements)} />
      <ListRow title="潮汐值与贴纸" subtitle="游玩获得的装饰积分，不能充值" actions={chevron('打开潮汐值', onOpenTide)} />
      <ListRow title="游戏统计" subtitle="打开次数、平台分布与最常玩" actions={chevron('打开游戏统计', onOpenStats)} />
      <ListRow title="游戏年报" subtitle="按真实记录回顾这一年" actions={chevron('打开游戏年报', onOpenAnnual)} />
      <ListRow title="联机大厅" subtitle="和好友一起玩 Java / Flash 游戏" actions={chevron('打开联机大厅', onOpenNetplay)} />
      <ListRow title="Flash 共享" subtitle="共享控制同一个 Flash 游戏" actions={chevron('打开 Flash 共享', onOpenFlashRoom)} />
    </SurfaceCard>

    <Text size="meta" tone="muted" className="bplusGroupLabel">同步与设备</Text>
    <SurfaceCard padding="none">
      <ListRow title="账号" subtitle={account ? (username ? `@${username} · 换设备登录同一账号` : '旧账号 · 设置用户名后可换设备登录') : '用户名 + 密码，换设备登录同一个账号'}
        meta={account ? '已登录' : '未登录'} actions={chevron('打开账号与登录', onOpenLogin)} />
      {cloudBackupAvailable() && <ListRow title="同步码云备份" subtitle="换设备用同步码恢复 · 最近 3 份，90 天有效"
        meta={rows === null ? '' : '可用'} actions={chevron('打开备份与恢复', onOpenBackup)} />}
      <ListRow title="设备" subtitle={deviceLabel()} meta="本机" actions={chevron('打开设备详情', onOpenDevice)} />
      <ListRow title="按键与手柄" subtitle="屏幕键盘、键位方案与实体手柄" actions={chevron('打开按键与手柄', onOpenKeyboard)} />
      <ListRow title="下载中心" subtitle="安装与下载任务" actions={chevron('打开下载中心', onOpenDownloads)} />
      <ListRow title="存储" subtitle={storage ? `已用 ${Math.round(storage.usage / 1024 / 1024)} MB / 可用 ${Math.round(storage.quota / 1024 / 1024)} MB` : '读取中…'} meta="本机" />
      <ListRow title="公告" subtitle="维护与版本通知" actions={chevron('打开公告', onOpenNotices)} />
    </SurfaceCard>

    <Text size="meta" tone="muted" className="bplusGroupLabel">应用</Text>
    <SurfaceCard padding="none">
      <ListRow title="设置" subtitle="主题、材质、密度与动效" actions={chevron('打开设置', onOpenSettings)} />
      <ListRow title="隐私说明" subtitle="本机保存什么、什么会上传" actions={chevron('打开隐私说明', onOpenPrivacy)} />
      <ListRow title="关于小潮霸王" subtitle="版本、构建与开源许可" actions={chevron('打开关于', onOpenAbout)} />
      {canDownloadApp() && <ListRow title="下载手机 App" subtitle="安装安卓包，离线也能玩" actions={<Button size="small" color="primary" onClick={() => window.open(APK_DOWNLOAD_URL, '_blank', 'noopener')}>下载</Button>} />}
    </SurfaceCard>

    {error && <StateView state="error" title="读取失败" description={error} />}
  </div>
}