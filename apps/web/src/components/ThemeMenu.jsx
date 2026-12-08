import { ActionSheet, Button } from 'antd-mobile'
import { useEffect, useRef, useState } from 'react'
import { useNativeBack } from '../native-back.js'
import { THEMES, useTheme } from '../theme.js'
import { useActionSheetKeys } from './use-action-sheet-keys.js'

function ThemeIcon() {
  return <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" />
  </svg>
}

/** 「主题」 in the header: an antd-mobile action sheet, with the current palette marked. */
export function ThemeMenu({ active }) {
  const [choice, setTheme] = useTheme()
  const [open, setOpen] = useState(false)
  const button = useRef(null)
  const close = () => {
    setOpen(false)
    button.current?.nativeElement?.focus({ preventScroll: true })
  }
  useNativeBack(open, close, { escape: true })
  useActionSheetKeys({
    open,
    popupClass: 'themeActionSheet',
    label: '主题',
    actions: THEMES.map(({ id }) => ({ role: 'menuitemradio', checked: choice === id })),
    initialIndex: Math.max(0, THEMES.findIndex(({ id }) => id === choice)),
    onClose: close,
  })
  useEffect(() => { if (!active) setOpen(false) }, [active])
  return <>
    <Button ref={button} className="headerAction" fill="none" aria-haspopup="dialog" aria-expanded={open} aria-label="主题" onClick={() => setOpen(true)}>
      <ThemeIcon /><span>主题</span>
    </Button>
    <ActionSheet
      visible={open}
      actions={THEMES.map(({ id, label }) => ({
        key: id,
        text: <span className="themeActionOption">
          <span className="themeSwatch" aria-hidden="true">
            {(id === 'system' ? ['dark', 'light'] : [id]).map((palette) => <i key={palette} data-app-theme={palette} />)}
          </span>
          <span>{label}</span>
          {choice === id && <span className="themeActionCheck" aria-hidden="true">✓</span>}
        </span>,
        onClick: () => { setTheme(id); close() },
      }))}
      cancelText="取消"
      closeOnMaskClick
      destroyOnClose
      onMaskClick={close}
      onClose={close}
      popupClassName="themeActionSheet"
    />
  </>
}
