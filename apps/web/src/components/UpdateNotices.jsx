import { Modal, NoticeBar } from 'antd-mobile'
import { GiftOutline, SoundOutline } from 'antd-mobile-icons'
import { useCallback, useEffect, useState } from 'react'
import { useNativeBack } from '../native-back.js'
import { isEmbeddedHost } from '../online.js'
import { cachedNotices, CHECK_INTERVAL_MS, hostDismissed, mergeDismissed, refreshNotices, rememberDismissed, resolveNoticesUrl, saveHostDismissed, selectNotices } from '../updates.js'
import { browserStorage } from '../storage.js'

const APP_VERSION = import.meta.env.VITE_APP_VERSION || ''
const DISMISSED_KEY = 'xiaochao-dismissed-notices'

function readJson(key, fallback) {
  try { return JSON.parse(browserStorage().getItem(key)) ?? fallback } catch { return fallback }
}

function writeJson(key, value) {
  try { browserStorage().setItem(key, JSON.stringify(value)) } catch {}
}

// A plain link click, not window.open: the APK's WebView hands target=_blank navigations to the system browser.
function openExternal(url) {
  const link = document.createElement('a')
  link.href = url
  link.target = '_blank'
  link.rel = 'noreferrer'
  link.click()
}

const Body = ({ text }) => (text ? <div className="noticeBody">{text}</div> : null)

/**
 * New-version and announcement popups (one at a time) and banner announcements. `popups` is false while a game or
 * a full-screen page covers the lobby: the queue waits instead of popping up over it.
 */
export function UpdateNotices({ popups: popupsAllowed = true }) {
  const [feed, setFeed] = useState(() => cachedNotices(browserStorage()))
  // The page's own list is the newer one within an APK launch, so it goes last.
  const [dismissed, setDismissed] = useState(() => {
    const stored = readJson(DISMISSED_KEY, [])
    return mergeDismissed(hostDismissed(window.__XIAOCHAO_RN_HOST__), Array.isArray(stored) ? stored : [])
  })

  useEffect(() => {
    const url = resolveNoticesUrl(import.meta.env.VITE_NOTICES_URL, isEmbeddedHost())
    if (!url) return undefined
    let alive = true
    let lastCheck = 0
    // A failed check keeps the cached result on screen; the next one is at the regular interval.
    const check = () => {
      lastCheck = Date.now()
      refreshNotices(url, browserStorage()).then((value) => { if (value && alive) setFeed(value) })
    }
    // Only while the page is in the foreground; coming back after the interval has passed checks right away.
    const tick = () => { if (document.visibilityState === 'visible') check() }
    const resumed = () => { if (document.visibilityState === 'visible' && Date.now() - lastCheck >= CHECK_INTERVAL_MS) check() }
    check()
    const timer = setInterval(tick, CHECK_INTERVAL_MS)
    document.addEventListener('visibilitychange', resumed)
    return () => { alive = false; clearInterval(timer); document.removeEventListener('visibilitychange', resumed) }
  }, [])

  const dismiss = useCallback((id) => {
    setDismissed((current) => {
      const next = rememberDismissed(current, id)
      writeJson(DISMISSED_KEY, next)
      saveHostDismissed(window.__XIAOCHAO_RN_HOST__, next)
      return next
    })
  }, [])

  const { popups, banners } = selectNotices(feed, { embedded: isEmbeddedHost(), appVersion: APP_VERSION, dismissed })
  const popup = popupsAllowed ? popups[0] : null
  useNativeBack(Boolean(popup), () => dismiss(popup.id))

  return <>
    {banners.length > 0 && (
      <div className="updateNotices">
        {banners.map((item) => (
          <NoticeBar
            key={item.id}
            color="alert"
            wrap
            closeable
            onClose={() => dismiss(item.id)}
            content={<><strong>{item.title}</strong><Body text={item.body} /></>}
            extra={item.url ? <a href={item.url} target="_blank" rel="noreferrer">查看</a> : null}
          />
        ))}
      </div>
    )}
    {popup && (
      // A new key per notice: closing one mounts the next as a fresh modal instead of swapping the content in place.
      <Modal
        key={popup.id}
        visible
        title={<span className="noticeTitle"><span className="noticeIcon" aria-hidden="true">{popup.kind === 'release' ? <GiftOutline /> : <SoundOutline />}</span>{popup.title}</span>}
        content={<Body text={popup.body} />}
        showCloseButton
        onClose={() => dismiss(popup.id)}
        actions={[
          ...(popup.link ? [{ key: 'link', text: popup.link.text, primary: true, onClick: () => openExternal(popup.link.url) }] : []),
          { key: 'dismiss', text: '知道了', onClick: () => dismiss(popup.id) },
        ]}
      />
    )}
  </>
}
