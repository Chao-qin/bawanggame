import { useEffect, useRef } from 'react'

/**
 * The desktop/tablet half of PickerSelect and ChoiceSelect: a real anchored listbox, not a phone bottom sheet.
 * The phone keeps the existing Picker/Sheet paths.
 */
export function SelectPopover({ open, title, groups, value, onPick, onClose, mode = 'desktop' }) {
  const ref = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    const onPointer = (event) => {
      if (ref.current?.contains(event.target) || event.target.closest?.('.pickerSelect')) return
      onClose()
    }
    const onKey = (event) => { if (event.key === 'Escape') onClose() }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, onClose])

  useEffect(() => {
    if (!open) return
    const selected = ref.current?.querySelector('[aria-selected="true"]')
    ;(selected || ref.current?.querySelector('.selectOption'))?.focus({ preventScroll: true })
  }, [open])

  if (!open) return null

  const move = (event) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    const items = [...(ref.current?.querySelectorAll('.selectOption:not(:disabled)') || [])]
    if (!items.length) return
    event.preventDefault()
    const index = items.indexOf(document.activeElement)
    const next = event.key === 'Home' ? 0
      : event.key === 'End' ? items.length - 1
      : event.key === 'ArrowDown' ? (index + 1) % items.length
      : (index - 1 + items.length) % items.length
    items[next].focus()
  }

  return <div ref={ref} className={'selectPopover' + (mode === 'pad' ? ' isPad' : '')} role="listbox" aria-label={title} onKeyDown={move}>
    {title && <div className="selectPopoverTitle">{title}</div>}
    {groups.map((group) => <div key={group.id} className="selectGroup">
      {group.label && <div className="selectGroupLabel">{group.label}</div>}
      {group.options.map((option) => <button key={option.value} type="button" className="selectOption"
        role="option" aria-selected={option.value === value} disabled={option.disabled}
        onClick={() => { onPick(option.value); onClose() }}>
        <span>{option.label}</span>
        {option.description && <small>{option.description}</small>}
      </button>)}
    </div>)}
  </div>
}

