import { Dialog } from 'antd-mobile'
import { useEffect, useRef, useState } from 'react'
import { useNativeBack } from '../native-back.js'
import { focusPage, keepTab, question } from './Sheet.jsx'

const box = () => document.querySelector('.confirmDialog')

/** Asks before something that cannot be undone: resolves to whether the player agreed. One question at a time, with the
 *  focus and Tab kept in it; Escape, the app host's back key and leaving the page (`active`) answer no. `getContainer`:
 *  where it is put, for one asked in a game. */
export function useConfirm(active = true, getContainer = undefined) {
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
        question.open = false
        setAsking(false)
        handler.close()
        resolve(answer)
      }
      pending.current = settle
      question.open = true
      // What had the focus would answer Enter once more until the dialog has it.
      opener?.blur?.()
      const handler = Dialog.show({
        content, getContainer, bodyClassName: 'confirmDialog', closeOnAction: false,
        // The button that asked may be gone with what was asked about.
        afterClose: () => {
          const at = document.activeElement
          if (!at || at === document.body || at.closest('.adm-center-popup, [hidden]')) focusPage(opener)
        },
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
