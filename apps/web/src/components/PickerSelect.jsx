import { useState } from 'react'
import { Picker } from 'antd-mobile'
import { DownOutline } from 'antd-mobile-icons'
import { usePopupOpen } from '../popup-open.js'
import './picker-select.css'

/**
 * A long choice (a game, a key) as the library's own dropdown: a button that names what is chosen, and a Picker over the
 * list. `options`: `{ value, label }[]`; the chosen one is the one whose `value` matches. Empty/undefined shows
 * `placeholder` and opens on the first option.
 */
export function PickerSelect({ value, options, onChange, title, placeholder = '请选择', disabled = false, className = '', getContainer, 'aria-label': ariaLabel }) {
  const [open, setOpen] = useState(false)
  usePopupOpen(open)
  const current = options.find((option) => option.value === value)
  return <>
    <button type="button" className={`pickerSelect ${className}`} disabled={disabled || !options.length}
      onClick={() => setOpen(true)} aria-haspopup="dialog" aria-expanded={open} aria-label={ariaLabel}>
      <span>{current?.label || placeholder}</span><DownOutline aria-hidden="true" />
    </button>
    <Picker visible={open} columns={[options]} value={current ? [value] : []} title={title} popupClassName="pickerPopup"
      getContainer={getContainer} onClose={() => setOpen(false)} onConfirm={(picked) => { onChange(picked[0]); setOpen(false) }} />
  </>
}
