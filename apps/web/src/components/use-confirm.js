import { Dialog } from 'antd-mobile'
import { useEffect, useState } from 'react'
import { useNativeBack } from '../native-back.js'
import { focusPage } from './Sheet.jsx'

/** Asks before something that cannot be undone; Escape and the app host's back key answer no. */
export function useConfirm() {
  const [asking, setAsking] = useState(false)
  const refuse = () => {
    setAsking(false)
    Dialog.clear()
  }
  useNativeBack(asking, refuse)
  useEffect(() => {
    if (!asking) return undefined
    const close = (event) => event.key === 'Escape' && refuse()
    window.addEventListener('keydown', close)
    return () => {
      window.removeEventListener('keydown', close)
      Dialog.clear()
    }
  }, [asking])
  return async (content, confirmText) => {
    const opener = document.activeElement
    setAsking(true)
    const confirmed = await Dialog.confirm({ content, confirmText, cancelText: '取消' })
    setAsking(false)
    // After what was asked about has changed: the button that asked may be gone with it.
    setTimeout(() => {
      const active = document.activeElement
      if (!active || active === document.body || active.closest('.adm-center-popup, [hidden]')) focusPage(opener)
    }, 350)
    return confirmed
  }
}
