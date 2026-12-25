import { useEffect, useRef, useState } from 'react'
import { Button, Popup } from 'antd-mobile'
import { keepTab, question } from '../components/Sheet.jsx'
import { ActionBarContext } from '../components/ActionBar.jsx'
import { useNativeBack } from '../native-back.js'
import { usePopupOpen } from '../popup-open.js'
import './runtime-sheet.css'

/**
 * The one bottom sheet every in-game panel uses (game settings, key schemes): same layer, size, header and close
 * behaviour. It takes the focus, so that keys are not the game's, and the back key and Escape close it. The header never
 * scrolls: content that can outgrow the sheet goes into a `.runtimeSheetScroll` (or the tabs of RuntimeSettingsSheet). It
 * renders into the player's overlay root (`getContainer`), which stays visible in fullscreen, and it is the only sheet
 * open at a time.
 */
export function RuntimeSheet({ visible, onClose, title, getContainer, children, forceRender = false }) {
  const panel = useRef(null)
  const [actionsHost, setActionsHost] = useState(null)
  useNativeBack(visible, onClose, { escape: true })
  usePopupOpen(visible)
  const opener = useRef(null)
  useEffect(() => {
    if (!visible) return undefined
    const original = document.activeElement
    if (original?.isConnected && !original.closest('.adm-popup') && original !== document.body) opener.current = original
    const sheet = panel.current
    const handleTab = (event) => { if (!question.open) keepTab(event, sheet) }
    if (!sheet?.contains(document.activeElement)) sheet?.focus({ preventScroll: true })
    window.addEventListener('keydown', handleTab)
    return () => {
      window.removeEventListener('keydown', handleTab)
      const at = document.activeElement
      const target = opener.current
      if (!question.open && target?.isConnected && (at === document.body || sheet?.contains(at))) {
        target.focus({ preventScroll: true })
      }
    }
  }, [visible])
  return <Popup
    visible={visible}
    onClose={onClose}
    closeOnMaskClick
    getContainer={getContainer}
    forceRender={forceRender}
    position="bottom"
    maskClassName="runtimeSheetMask"
    bodyClassName="runtimeSheet"
    afterShow={() => { if (visible && !question.open && !panel.current?.contains(document.activeElement)) panel.current?.focus({ preventScroll: true }) }}
  >
    <ActionBarContext.Provider value={actionsHost}><section ref={panel} className="runtimeSheetPanel" role="dialog" aria-modal={visible || undefined} aria-hidden={!visible || undefined}
      aria-label={title} tabIndex={-1} inert={visible ? undefined : ''} data-open={visible}>
      <header className="runtimeSheetHeader">
        <h2>{title}</h2>
        <Button size="small" fill="none" onClick={onClose}>关闭</Button>
      </header>
      {children}
    <div className="uiActionBarHost" ref={setActionsHost} />
    </section></ActionBarContext.Provider>
  </Popup>
}
