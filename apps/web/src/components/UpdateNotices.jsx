import { Button, Modal, NoticeBar } from 'antd-mobile'
import { BellOutline, GiftOutline } from 'antd-mobile-icons'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useNativeBack } from '../native-back.js'
import { usePopupOpen } from '../popup-open.js'
import { isEmbeddedHost } from '../online.js'
import { cachedNotices, CHECK_INTERVAL_MS, hostDismissed, mergeDismissed, refreshNotices, rememberDismissed, resolveNoticesUrl, saveHostDismissed, selectNotices } from '../updates.js'
import { browserStorage } from '../storage.js'
import { StatusBanner } from './ListView.jsx'
import { cleanReleaseText } from '../release-notes.js'
import { Sheet } from './Sheet.jsx'

const APP_VERSION = import.meta.env.VITE_APP_VERSION || ''
const DISMISSED_KEY = 'xiaochao-dismissed-notices'
const READ_KEY = 'xiaochao-read-notices'

function readIds(key) {
  try {
    const ids = JSON.parse(browserStorage().getItem(key))
    return Array.isArray(ids) ? ids : []
  } catch { return [] }
}

// A plain link click, not window.open: the APK's WebView hands target=_blank navigations to the system browser.
function openExternal(url) {
  const link = document.createElement('a')
  link.href = url
  link.target = '_blank'
  link.rel = 'noreferrer'
  link.click()
}

const Body = ({ text }) => {
  const clean = cleanReleaseText(text)
  return clean ? <div className="noticeBody">{clean}</div> : null
}

function useNoticeIds(key, hostIds, saveHost) {
  const [ids, setIds] = useState(() => mergeDismissed(hostIds, readIds(key)))
  const latest = useRef(ids)
  const remember = (id) => {
    const next = rememberDismissed(mergeDismissed(latest.current, readIds(key)), id)
    latest.current = next
    setIds(next)
    try { browserStorage().setItem(key, JSON.stringify(next)) } catch {}
    saveHost(next)
  }
  useEffect(() => {
    const sync = (event) => {
      if (event.key !== key) return
      const next = mergeDismissed(latest.current, readIds(key))
      latest.current = next
      setIds(next)
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [key])
  return [ids, remember]
}

export function useUpdateNotices(enabled) {
  const host = window.__XIAOCHAO_RN_HOST__
  const embedded = isEmbeddedHost()
  const url = resolveNoticesUrl(import.meta.env.VITE_NOTICES_URL, embedded)
  const [feed, setFeed] = useState(() => cachedNotices(browserStorage()))
  const [status, setStatus] = useState(url ? 'loading' : 'idle')
  const [dismissed, dismiss] = useNoticeIds(DISMISSED_KEY, hostDismissed(host), ids => saveHostDismissed(host, ids))
  const [read, rememberRead] = useNoticeIds(READ_KEY, Array.isArray(host?.readNotices) ? host.readNotices : [], ids => host?.send?.('notices.read', { ids }))
  const refresh = useRef(null)

  useEffect(() => {
    if (!url || !enabled) return undefined
    let alive = true
    let pending = false
    let lastCheck = 0
    const check = async () => {
      if (pending) return
      pending = true
      lastCheck = Date.now()
      setStatus('loading')
      const value = await refreshNotices(url, browserStorage())
      pending = false
      if (!alive) return
      if (value) setFeed(value)
      setStatus(value ? 'idle' : 'error')
    }
    refresh.current = check
    // Only while the page is in the foreground; coming back after the interval has passed checks right away.
    const tick = () => { if (document.visibilityState === 'visible') check() }
    const resumed = () => { if (document.visibilityState === 'visible' && Date.now() - lastCheck >= CHECK_INTERVAL_MS) check() }
    check()
    const timer = setInterval(tick, CHECK_INTERVAL_MS)
    document.addEventListener('visibilitychange', resumed)
    return () => {
      alive = false
      refresh.current = null
      clearInterval(timer)
      document.removeEventListener('visibilitychange', resumed)
    }
  }, [enabled, url])

  const { entries, popups, banners } = selectNotices(feed, { embedded, appVersion: APP_VERSION, dismissed })
  const seen = new Set([...dismissed, ...read])
  const markRead = (id) => {
    if (popups.some(item => item.id === id)) dismiss(id)
    else if (!seen.has(id)) rememberRead(id)
  }
  const markAllRead = () => {
    for (const item of entries) if (!seen.has(item.id) && !popups.some((popup) => popup.id === item.id)) rememberRead(item.id)
  }
  return { entries, popups, banners, seen, dismiss, markRead, markAllRead, status, retry: () => refresh.current?.() }
}

export function NoticeCenter({ notices, open, onOpenChange }) {
  const { entries, seen, status, markRead, markAllRead, retry } = notices
  const [selectedId, setSelectedId] = useState(null)
  const [filter, setFilter] = useState('all')
  const selected = open ? entries.find(item => item.id === selectedId) : null
  const detailHeading = useRef(null)
  const opener = useRef(null)
  const unread = entries.filter(item => !seen.has(item.id)).length
  const shown = filter === 'unread' ? entries.filter((item) => !seen.has(item.id)) : entries

  useLayoutEffect(() => {
    if (selected) detailHeading.current?.focus()
    else if (open) opener.current?.focus()
  }, [open, selected?.id])

  const close = () => {
    if (selected) setSelectedId(null)
    else {
      opener.current = null
      onOpenChange(false)
    }
  }

  return <>
    <Button
      className="headerAction"
      fill="none"
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-label={unread ? `公告，${unread} 条未读` : '公告'}
      onClick={(event) => {
        event.currentTarget.focus()
        opener.current = null
        setSelectedId(null)
        onOpenChange(true)
      }}
    >
      <BellOutline aria-hidden="true" />
      {unread > 0 && <span className="headerNoticeBadge" aria-hidden="true">{unread}</span>}
    </Button>
    <Sheet open={open} label="公告" onClose={close}>
      <header className="optionHead">
        <h2 className="noticeCenterTitle">{selected ? '公告详情' : '公告'}</h2>
        <Button fill="none" onClick={close}>{selected ? '返回列表' : '关闭'}</Button>
      </header>
      <div hidden={Boolean(selected)}>
        <div className="noticeFilterRow">
          <div className="noticeFilters" role="tablist" aria-label="公告筛选">
            <button type="button" role="tab" aria-selected={filter === 'all'} className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>全部</button>
            <button type="button" role="tab" aria-selected={filter === 'unread'} className={filter === 'unread' ? 'on' : ''} onClick={() => setFilter('unread')}>未读 {unread ? `(${unread})` : ''}</button>
          </div>
          {unread > 0 && <Button size="mini" fill="none" onClick={markAllRead}>全部已读</Button>}
        </div>
        {shown.length > 0 ? <ul className="noticeCenterList">
          {shown.map(item => <li key={item.id}>
            <Button fill="none" block onClick={(event) => {
              opener.current = event.currentTarget
              markRead(item.id)
              setSelectedId(item.id)
            }}>
              <span>{item.title}</span>
              {!seen.has(item.id) && <small className="noticeUnread">未读</small>}
            </Button>
          </li>)}
        </ul> : entries.length > 0 ? <p className="noticeCenterEmpty">没有未读公告</p>
          : status === 'loading' ? <StatusBanner tone="loading">正在加载公告</StatusBanner>
          : status === 'error' ? <StatusBanner tone="error" onRetry={retry}>公告加载失败</StatusBanner>
            : <p className="noticeCenterEmpty">暂无公告</p>}
      </div>
      {selected && <article className="noticeCenterDetail">
        <h3 ref={detailHeading} tabIndex={-1}>{selected.title}</h3>
        <Body text={selected.body} />
        {selected.link && <Button fill="outline" onClick={() => openExternal(selected.link.url)}>{selected.link.text}</Button>}
      </article>}
    </Sheet>
  </>
}

export function UpdateNotices({ notices, popups: popupsAllowed }) {
  const { popups, banners, dismiss, markRead } = notices
  const popup = popupsAllowed ? popups[0] : null
  useNativeBack(Boolean(popup), () => dismiss(popup.id))
  usePopupOpen(Boolean(popup))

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
            extra={item.url ? <a href={item.url} target="_blank" rel="noreferrer" onClick={() => markRead(item.id)}>查看</a> : null}
          />
        ))}
      </div>
    )}
    {popup && (
      // A new key per notice: closing one mounts the next as a fresh modal instead of swapping the content in place.
      <Modal
        key={popup.id}
        visible
        title={<span className="noticeTitle"><span className="noticeIcon" aria-hidden="true">{popup.kind === 'release' ? <GiftOutline /> : <BellOutline />}</span>{popup.title}</span>}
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
