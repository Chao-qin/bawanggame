import { Button, Dialog, Popup } from 'antd-mobile'
import './runtime-sheet.css'

/** Asks before something that cannot be undone, over a game's sheet: resolves to whether the player agreed. */
export const runtimeConfirm = (content, confirmText, getContainer) => Dialog.confirm({ content, confirmText, cancelText: '取消', getContainer })

/**
 * The one bottom sheet every in-game panel uses (game settings, key schemes): same layer, size, header and close
 * behaviour. The header never scrolls: content that can outgrow the sheet goes into a `.runtimeSheetScroll` (or the
 * tabs of RuntimeSettingsSheet). It renders into the player's overlay root (`getContainer`), which stays visible in
 * fullscreen, and it is the only sheet open at a time.
 */
export function RuntimeSheet({ visible, onClose, title, getContainer, children, forceRender = false }) {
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
  >
    <section className="runtimeSheetPanel" role="dialog" aria-modal="true" aria-label={title}>
      <header className="runtimeSheetHeader">
        <strong>{title}</strong>
        <Button size="small" fill="none" onClick={onClose}>关闭</Button>
      </header>
      {children}
    </section>
  </Popup>
}
