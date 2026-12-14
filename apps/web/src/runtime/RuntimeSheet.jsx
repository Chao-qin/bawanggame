import { useEffect, useRef, useState } from 'react'
import { Button, Popup } from 'antd-mobile'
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
  useEffect(() => {
    if (visible && !panel.current?.contains(document.activeElement)) panel.current?.focus({ preventScroll: true })
  }, [visible])
  return <Popup
    visible={visible}
    onMaskClick={onClose}
    onClose={onClose}
    closeOnMaskClick
    getContainer={getContainer}
    forceRender={forceRender}
    position="bottom"
    maskClassName="runtimeSheetMask"
    bodyClassName="runtimeSheet"
    afterShow={() => { if (!panel.current?.contains(document.activeElement)) panel.current?.focus({ preventScroll: true }) }}
  >
    <ActionBarContext.Provider value={actionsHost}><section ref={panel} className="runtimeSheetPanel" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} data-open={visible}>
      <header className="runtimeSheetHeader">
        <strong>{title}</strong>
        <Button size="small" fill="none" onClick={onClose}>关闭</Button>
      </header>
      {children}
    <div className="uiActionBarHost" ref={setActionsHost} />
    </section></ActionBarContext.Provider>
  </Popup>
}
