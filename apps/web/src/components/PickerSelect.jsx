import { useEffect, useState } from 'react'
import { Picker } from 'antd-mobile'
import { DownOutline } from 'antd-mobile-icons'
import { usePopupOpen } from '../popup-open.js'
import { SelectPopover } from './SelectPopover.jsx'
import { selectMode } from '../select-mode.js'
import './picker-select.css'

/**
 * A long choice (a game, a key) as the library's own dropdown: a button that names what is chosen, then a platform
 * appropriate menu. Phones get the antd-mobile Picker sheet; desktop/tablet get an anchored listbox.
 * `options`: `{ value, label }[]`; the chosen one is the one whose `value` matches.
 */
export function PickerSelect({ value, options, onChange, title, placeholder = '请选择', disabled = false, className = '', getContainer, 'aria-label': ariaLabel }) {
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState(selectMode)
  usePopupOpen(open)
  useEffect(() => {
    const sync = () => setMode(selectMode())
    window.addEventListener('resize', sync)
    return () => window.removeEventListener('resize', sync)
  }, [])
  const current = options.find((option) => option.value === value)
  const groups = [{ id: 'main', options }]
  return <span className="selectAnchor">
    <button type="button" className={`pickerSelect ${className}`} disabled={disabled || !options.length}
      onClick={() => setOpen((next) => (mode === 'sheet' ? true : !next))}
      aria-haspopup={mode === 'sheet' ? 'dialog' : 'listbox'} aria-expanded={open} aria-label={ariaLabel}>
      <span>{current?.label || placeholder}</span><DownOutline aria-hidden="true" />
    </button>
    {mode === 'sheet'
      ? <Picker visible={open} columns={[options]} value={current ? [value] : []} title={title} popupClassName="pickerPopup"
          getContainer={getContainer} onClose={() => setOpen(false)} onConfirm={(picked) => { onChange(picked[0]); setOpen(false) }} />
      : <SelectPopover open={open} title={title} groups={groups} value={value} mode={mode}
          onPick={onChange} onClose={() => setOpen(false)} />}
  </span>
}