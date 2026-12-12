import { Button } from 'antd-mobile'
import { DownlandOutline } from 'antd-mobile-icons'
import { APK_DOWNLOAD_URL } from '../updates.js'
import { isEmbeddedHost } from '../online.js'

function isStandalone() {
  return window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true
}

// Temporarily replaces the add-shortcut entry: web visitors go straight to the app package instead.
// The packaged app already is the app, so the entry stays hidden there, like the shortcut was.
export function DownloadAppButton() {
  if (isStandalone() || isEmbeddedHost()) return null
  return (
    <Button className="headerAction" fill="none" onClick={() => window.open(APK_DOWNLOAD_URL, '_blank', 'noopener')} aria-label="下载手机 App">
      <DownlandOutline aria-hidden="true" />
    </Button>
  )
}
