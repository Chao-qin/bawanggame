import { AddCircleOutline } from 'antd-mobile-icons'
import { Button, Popup } from 'antd-mobile'
import { useEffect, useState } from 'react'
import { useNativeBack } from '../native-back.js'
import { isEmbeddedHost } from '../online.js'
import { usePopupOpen } from '../popup-open.js'

function isStandalone() {
  return window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true
}

export function InstallShortcutButton({ active }) {
  const [installPrompt, setInstallPrompt] = useState(null)
  const [messageVisible, setMessageVisible] = useState(false)
  const [standalone, setStandalone] = useState(() => isStandalone())

  useEffect(() => {
    const handleBeforeInstallPrompt = (event) => {
      event.preventDefault()
      setInstallPrompt(event)
    }
    const handleInstalled = () => {
      setInstallPrompt(null)
      setStandalone(true)
    }
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
    window.addEventListener('appinstalled', handleInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
      window.removeEventListener('appinstalled', handleInstalled)
    }
  }, [])

  async function install() {
    if (installPrompt) {
      installPrompt.prompt()
      await installPrompt.userChoice
      setInstallPrompt(null)
      return
    }
    setMessageVisible(true)
  }

  useNativeBack(messageVisible, () => setMessageVisible(false), { escape: true })
  usePopupOpen(messageVisible)
  useEffect(() => { if (!active) setMessageVisible(false) }, [active])
  // The packaged app already has its icon: a browser install shortcut is a web affordance, not an app one.
  if (standalone || isEmbeddedHost()) return null

  const message = '请打开浏览器菜单，选择「添加到主屏幕」或「安装应用」，即可在桌面创建快捷方式。'

  return (
    <>
      <Button className="headerAction installShortcut" fill="none" onClick={install} aria-label="添加到桌面">
        <AddCircleOutline aria-hidden="true" />
      </Button>
      <Popup visible={messageVisible} onMaskClick={() => setMessageVisible(false)} onClose={() => setMessageVisible(false)} position="bottom">
        <div className="installShortcutMessage">
          <strong>添加到桌面</strong>
          <p>{message}</p>
          <Button color="primary" block onClick={() => setMessageVisible(false)}>知道了</Button>
        </div>
      </Popup>
    </>
  )
}
