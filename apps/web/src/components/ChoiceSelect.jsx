import { useId, useState } from 'react'
import { Button, Radio } from 'antd-mobile'
import { DownOutline } from 'antd-mobile-icons'
import { Sheet } from './Sheet.jsx'
import './picker-select.css'
import './choice-select.css'

/** One value across all categories. Categories organize the menu, never create independent selections. */
export function ChoiceSelect({ value, groups, onChange, title, disabled = false, getContainer }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const current = groups.flatMap((group) => group.options).find((option) => option.value === value)
  return <>
    <button type="button" className="pickerSelect choiceSelect" disabled={disabled} aria-label={title} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
      <span>{current?.label || '请选择'}</span><DownOutline aria-hidden="true" />
    </button>
    <Sheet open={open} label={title} onClose={() => setOpen(false)} className="choicePopup" getContainer={getContainer}>
      <header className="sheetHead"><strong id={id}>{title}</strong><Button size="small" fill="none" onClick={() => setOpen(false)}>关闭</Button></header>
      <Radio.Group value={value} onChange={(next) => { onChange(next); setOpen(false) }}>
        <div className="choiceMenu" role="radiogroup" aria-labelledby={id}>
          {groups.map((group) => <section key={group.id} className="choiceCategory" aria-label={group.label || undefined}>
            {group.label && <h3>{group.label}</h3>}
            {group.options.map((option) => <Radio key={option.value} value={option.value} disabled={option.disabled} block>
              <span>{option.label}</span>{option.description && <small>{option.description}</small>}
            </Radio>)}
          </section>)}
        </div>
      </Radio.Group>
    </Sheet>
  </>
}
