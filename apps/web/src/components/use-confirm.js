import { Dialog } from 'antd-mobile'
import { useEffect, useRef, useState } from 'react'
import { useNativeBack } from '../native-back.js'
import { focusPage, keepTab } from './Sheet.jsx'

const box = () => document.querySelector('.confirmDialog')

/** Asks before something that cannot be undone: resolves to whether the player agreed. One question at a time, with the
 *  focus and Tab kept in it; Escape, the app host's back key and leaving the page (`active`) answer no. */
export function useConfirm(active = true) {
  const [asking, setAsking] = useState(false)
  const pending = useRef(null)
  const refuse = () => pending.current?.(false)
  useNativeBack(asking, refuse, { escape: true })
  useEffect(() => {
    if (!asking) return undefined
    const tab = (event) => keepTab(event, box())
    window.addEventListener('keydown', tab)
    return () => window.removeEventListener('keydown', tab)
  }, [asking])
  useEffect(() => { if (!active) refuse() }, [active])
  useEffect(() => refuse, [])
  return (content, confirmText) => {
    if (pending.current) return Promise.resolve(false)
    const opener = document.activeElement
    setAsking(true)
    return new Promise((resolve) => {
      const settle = (answer) => {
        if (pending.current !== settle) return
        pending.current = null
        setAsking(false)
        handler.close()
        // After what was asked about has changed: the button that asked may be gone with it.
        setTimeout(() => {
          const at = document.activeElement
          if (!pending.current && (!at || at === document.body || at.closest('.adm-center-popup, [hidden]'))) focusPage(opener)
        }, 350)
        resolve(answer)
      }
      pending.current = settle
      // What had the focus would answer Enter once more until the dialog has it.
      opener?.blur?.()
      const handler = Dialog.show({
        content, bodyClassName: 'confirmDialog', closeOnAction: false,
        afterShow: () => {
          const dialog = box()
          dialog?.setAttribute('role', 'alertdialog')
          dialog?.setAttribute('aria-modal', 'true')
          dialog?.setAttribute('aria-label', content)
          dialog?.querySelector('button')?.focus()
        },
        actions: [[{ key: 'cancel', text: '取消', onClick: () => settle(false) }, { key: 'confirm', text: confirmText, bold: true, danger: true, onClick: () => settle(true) }]],
      })
    })
  }
}
