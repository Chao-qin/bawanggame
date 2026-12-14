import { Button } from 'antd-mobile'
import { CloseOutline, DownlandOutline } from 'antd-mobile-icons'
import { useEffect, useRef, useState } from 'react'
import { pickGuideReason } from '../app-guide.js'
import { isEmbeddedHost } from '../online.js'
import { APK_DOWNLOAD_URL } from '../updates.js'

function isStandalone() {
  return window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true
}

/**
 * The web page's (never the app's) invitation to install the app. It shows at least once per open: as a soft card in
 * the lobby, or a small non-blocking pill during a game. Closing it lasts until the next open.
 */
export function AppDownloadGuide({ variant = null }) {
  const [reason] = useState(() => pickGuideReason())
  const [visible, setVisible] = useState(false)
  const [closed, setClosed] = useState(false)
  // Once the lobby card has been seen in this open, a game does not need the compact reminder on top of its controls.
  const seenInLobby = useRef(false)
  const embedded = isEmbeddedHost()
  const standalone = isStandalone()
  const full = variant === 'lobby'
  if (visible && full) seenInLobby.current = true

  useEffect(() => {
    if (!variant || closed || embedded || standalone || visible) return undefined
    // The lobby card can arrive soon; during a game it waits until the first rush of play is over.
    const timer = setTimeout(() => setVisible(true), full ? 2400 : 7000)
    return () => clearTimeout(timer)
  }, [variant, closed, embedded, standalone, visible, full])

  // Outside the lobby the invitation is a passing reminder, not a layer that stays over the game.
  useEffect(() => {
    if (!visible || closed || full) return undefined
    const timer = setTimeout(() => setClosed(true), 12_000)
    return () => clearTimeout(timer)
  }, [visible, closed, full])

  if (!variant || !visible || closed || embedded || standalone || (!full && seenInLobby.current)) return null

  const download = () => {
    setClosed(true)
    window.open(APK_DOWNLOAD_URL, '_blank', 'noopener')
  }

  const close = (
    <Button size="small" fill="none" className="appGuideClose" onClick={() => setClosed(true)} aria-label="关闭下载提示">
      <CloseOutline aria-hidden="true" />
    </Button>
  )
  const copy = (
    <div className="appGuideCopy">
      <strong>{reason.title}</strong>
      {full && <p>{reason.body}</p>}
    </div>
  )

  // The lobby card stacks the invitation above a full-width button, so the copy keeps the card's full width on a phone.
  if (full) {
    return <aside className="appGuide appGuideCard" role="complementary" aria-label="下载小潮霸王 App" aria-live="polite">
      <div className="appGuideHead">
        <div className="appGuideIcon" aria-hidden="true"><DownlandOutline /></div>
        {copy}
        {close}
      </div>
      <Button block color="primary" className="appGuideDownload" onClick={download}>
        <DownlandOutline aria-hidden="true" />下载 App
      </Button>
    </aside>
  }

  return <aside className="appGuide appGuidePill" role="complementary" aria-label="下载小潮霸王 App" aria-live="polite">
    <div className="appGuideIcon" aria-hidden="true"><DownlandOutline /></div>
    {copy}
    <div className="appGuideActions">
      <Button size="small" color="primary" onClick={download}>装 App</Button>
      {close}
    </div>
  </aside>
}
