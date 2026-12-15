import { Button, Toast } from 'antd-mobile'
import { useEffect, useState } from 'react'
import { checkUpdate } from '../about.js'
import { cloudBackupAvailable } from '../cloud-backup.js'
import { isEmbeddedHost } from '../online.js'
import { APK_DOWNLOAD_URL } from '../updates.js'
import { ListRow } from './ListRow.js'
import { SurfaceCard } from './SurfaceCard.js'
import { Text } from './Text.js'
import './settings-page.css'

const appVersion = import.meta.env.VITE_APP_VERSION || '开发版'
const buildTime = typeof __BUILD_TIME__ === 'string' ? __BUILD_TIME__ : ''
const bytesText = (bytes) => {
  if (!bytes) return '—'
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`
}
const modeLabel = () => {
  if (isEmbeddedHost()) return '安卓应用内'
  if (globalThis.matchMedia?.('(display-mode: standalone)').matches || globalThis.navigator?.standalone === true) return '已安装到桌面'
  return '浏览器'
}
const stampText = (value) => {
  if (!value) return '本地开发版'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN', { hour12: false })
}
const UPDATE_TEXT = {
  idle: '从本项目的公告源读取最新版本，不会伪造版本号。',
  checking: '正在检查…',
  latest: '已经是最新版本。',
  none: '公告源里还没有发布版本。',
  offline: '检查失败：网络不可用或公告源没有响应，请稍后重试。',
  unavailable: '这个安装包没有自己的公告源，无法在这里检查更新。',
}

/** L1 关于: version, build, storage, a real update check, the privacy note and the licence file. */
export function AboutPage({ onOpenPrivacy }) {
  const [storage, setStorage] = useState(null)
  const [update, setUpdate] = useState({ state: 'idle' })
  useEffect(() => { navigator.storage?.estimate?.().then(setStorage).catch(() => {}) }, [])
  const check = async () => {
    setUpdate({ state: 'checking' })
    setUpdate(await checkUpdate({
      embedded: isEmbeddedHost(),
      configured: import.meta.env.VITE_NOTICES_URL || '',
      appVersion,
    }))
  }
  const copy = async () => {
    const text = [
      `版本 ${appVersion}`,
      `构建 ${stampText(buildTime)}`,
      `运行方式 ${modeLabel()}`,
      `视口 ${globalThis.innerWidth}×${globalThis.innerHeight}`,
      `云备份 ${cloudBackupAvailable() ? '可用' : '不可用'}`,
    ].join('\n')
    try { await navigator.clipboard.writeText(text); Toast.show({ content: '诊断信息已复制' }) } catch { Toast.show({ content: '无法复制，请手动截图' }) }
  }
  return <div className="settingsPage">
    <SurfaceCard padding="md">
      <Text size="label" tone="accent">关于</Text>
      <Text as="h2" size="title">小潮霸王</Text>
      <Text size="meta" tone="muted">老游戏，正当潮。Java、冒泡、Flash、网页与经典主机，打开就能玩。</Text>
      <dl className="aboutMeta">
        <div><dt>版本</dt><dd>{appVersion}</dd></div>
        <div><dt>构建</dt><dd>{stampText(buildTime)}</dd></div>
        <div><dt>运行方式</dt><dd>{modeLabel()}</dd></div>
        <div><dt>本机存储</dt><dd>{storage ? `已用 ${bytesText(storage.usage)} / 可用 ${bytesText(storage.quota)}` : '读取中…'}</dd></div>
      </dl>
    </SurfaceCard>

    <SurfaceCard padding="md">
      <Text as="h2" size="heading">更新</Text>
      <Text size="meta" tone="muted">{UPDATE_TEXT[update.state] || UPDATE_TEXT.idle}</Text>
      {update.state === 'available' && <Text size="meta" tone="accent">最新安装包 {update.version}</Text>}
      <div className="settingsChips">
        <Button size="small" color="primary" loading={update.state === 'checking'} onClick={check}>检查更新</Button>
        {(update.state === 'available' || update.state === 'latest') && <Button size="small" fill="outline" onClick={() => window.open(update.url || APK_DOWNLOAD_URL, '_blank', 'noopener')}>下载安装包</Button>}
      </div>
      <Text size="meta" tone="muted">网页版刷新即是最新；这里检查的是安卓安装包的发布版本。</Text>
    </SurfaceCard>

    <SurfaceCard padding="none">
      <ListRow title="隐私说明" subtitle="本机保存什么、什么会上传、如何清除" actions={<Button size="small" fill="none" className="bplusRowChevron" aria-label="打开隐私说明" onClick={onOpenPrivacy}>›</Button>} />
      <ListRow title="开源许可" subtitle="第三方组件与运行时的许可清单" actions={<Button size="small" fill="outline" onClick={() => window.open('/licenses.txt', '_blank', 'noopener')}>查看</Button>} />
      <ListRow title="诊断信息" subtitle="版本、构建、运行方式与视口" actions={<Button size="small" fill="outline" onClick={copy}>复制</Button>} />
    </SurfaceCard>
  </div>
}