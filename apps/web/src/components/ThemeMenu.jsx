import { Button } from 'antd-mobile'
import { useEffect, useRef, useState } from 'react'
import { useNativeBack } from '../native-back.js'
import { THEMES, useTheme } from '../theme.js'

function ThemeIcon() {
  return <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" />
  </svg>
}

/** 「主题」 in the header: a popover under the button, on phones a bottom sheet (mobile-ui.css). */
export function ThemeMenu({ active }) {
  const [choice, setTheme] = useTheme()
  const [open, setOpen] = useState(false)
  const button = useRef(null)
  const menu = useRef(null)
  useEffect(() => {
    if (open) menu.current.querySelector('[aria-checked="true"]').focus({ preventScroll: true })
  }, [open])
  const close = () => {
    setOpen(false)
    button.current?.nativeElement?.focus({ preventScroll: true })
  }
  useNativeBack(open, close)
  useEffect(() => { if (!active) setOpen(false) }, [active])
  const move = (event) => {
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault()
      event.stopPropagation()
      close()
      return
    }
    const options = [...menu.current.querySelectorAll('[role="menuitemradio"]')]
    const at = options.indexOf(document.activeElement)
    const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: -1 }[event.key]
    if (next === undefined) return
    event.preventDefault()
    options[(next + options.length) % options.length].focus()
  }
  return <>
    <Button ref={button} className="headerAction" fill="none" aria-haspopup="menu" aria-expanded={open} aria-label="主题" onClick={() => setOpen(!open)}>
      <ThemeIcon /><span>主题</span>
    </Button>
    {open && <>
      <div className="themeBackdrop" onClick={close} />
      <div ref={menu} className="themeMenu" role="menu" aria-label="主题" onKeyDown={move}>
        {THEMES.map(({ id, label }) => <button key={id} type="button" role="menuitemradio" aria-checked={choice === id} tabIndex={choice === id ? 0 : -1}
          className="themeOption" onClick={() => { setTheme(id); close() }}>
          <span className="themeSwatch" aria-hidden="true">
            {(id === 'system' ? ['dark', 'light'] : [id]).map((palette) => <i key={palette} data-app-theme={palette} />)}
          </span>
          <span>{label}</span>
        </button>)}
      </div>
    </>}
  </>
}
