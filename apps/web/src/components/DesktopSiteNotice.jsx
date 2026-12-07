import { NoticeBar } from 'antd-mobile'
import { useState } from 'react'
import { isEmbeddedHost } from '../online.js'
import { desktopSiteOnPhone } from '../responsive.js'

const DISMISSED_KEY = 'xiaochao-desktop-site-notice'

/** A phone browsing with 「桌面版网站」 on gets the desktop layout; only the browser setting can undo that. */
export function DesktopSiteNotice() {
  const [show, setShow] = useState(() => {
    // The app has no browser menu to point at, and its WebView cannot request the desktop site.
    if (isEmbeddedHost()) return false
    try { if (sessionStorage.getItem(DISMISSED_KEY)) return false } catch {}
    return desktopSiteOnPhone()
  })
  if (!show) return null
  return (
    <div className="updateNotices">
      <NoticeBar
        color="info"
        wrap
        closeable
        onClose={() => {
          try { sessionStorage.setItem(DISMISSED_KEY, '1') } catch {}
          setShow(false)
        }}
        content="浏览器开启了「桌面版网站」，页面按电脑布局显示。在浏览器菜单（⋮）中取消勾选「桌面版网站」即可恢复手机布局。"
      />
    </div>
  )
}
