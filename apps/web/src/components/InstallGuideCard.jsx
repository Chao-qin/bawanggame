import { Button } from 'antd-mobile'
import { useEffect, useState } from 'react'
import { dismissInstallGuide, isStandalone, readInstallDismissed, shouldShowInstallGuide } from '../install-guide.js'
import { isEmbeddedHost } from '../online.js'
import { APK_DOWNLOAD_URL } from '../updates.js'
import { Text } from './Text.js'

/**
 * B+ install card for browser visitors. It prefers the browser's own install prompt; without one it links to the
 * Android package. Closing hides it for this visit, "不再提示" remembers the choice.
 */
export function InstallGuideCard() {
  const [closed, setClosed] = useState(false)
  const [prompt, setPrompt] = useState(null)
  const [installed, setInstalled] = useState(false)
  const visible = shouldShowInstallGuide({ embedded: isEmbeddedHost(), standalone: isStandalone(), dismissed: readInstallDismissed() })
  useEffect(() => {
    const offer = (event) => { event.preventDefault(); setPrompt(event) }
    const done = () => { setInstalled(true); setPrompt(null) }
    window.addEventListener('beforeinstallprompt', offer)
    window.addEventListener('appinstalled', done)
    return () => {
      window.removeEventListener('beforeinstallprompt', offer)
      window.removeEventListener('appinstalled', done)
    }
  }, [])
  if (!visible || closed || installed) return null
  const install = async () => {
    if (!prompt) { window.open(APK_DOWNLOAD_URL, '_blank', 'noopener'); return }
    try { await prompt.prompt(); const choice = await prompt.userChoice; if (choice?.outcome === 'accepted') setClosed(true) } catch {}
    setPrompt(null)
  }
  return <aside className="bplusInstallCard" aria-label="安装应用">
    <span className="bplusInstallArt" aria-hidden="true">潮</span>
    <span className="bplusInstallText">
      <Text as="strong" size="body" weight={700}>把小潮霸王装到桌面</Text>
      <Text size="meta" tone="muted">离线也能打开，游戏与存档留在本机。{prompt ? '' : '也可以下载安卓安装包。'}</Text>
    </span>
    <span className="bplusInstallActions">
      <Button size="small" color="primary" onClick={install}>{prompt ? '安装' : '下载'}</Button>
      <button type="button" className="bplusInstallClose" aria-label="这次先不安装" onClick={() => setClosed(true)}>稍后</button>
      <button type="button" className="bplusInstallClose" onClick={() => { dismissInstallGuide(); setClosed(true) }}>不再提示</button>
    </span>
  </aside>
}