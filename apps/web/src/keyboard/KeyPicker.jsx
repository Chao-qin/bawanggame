import { useEffect, useRef, useState } from 'react'
import { Button } from 'antd-mobile'
import { Sheet } from '../components/Sheet.jsx'
import { CONTROL_GROUPS, placeKeys, targetGroups } from './native-keys.js'
import { controlName, targetLabel } from './system.js'
import './key-picker.css'

const capOf = (key, family, names) => (/^(button|axis):/.test(key) ? controlName(key, names)
  : targetLabel(/^[a-z]/.test(key) ? 'phone' : family === 'libretro' ? 'libretro' : 'flash', key, { cap: true }))

/** One native keyboard as key caps. `valueOf(key)`: what the key is picked as, null for one that cannot be. */
function NativeKeyboard({ group, family, names, current, valueOf, onPick }) {
  const { columns, rows, keys } = placeKeys(group)
  return <div className="nativeKeyboard" data-group={group.id} role="group" aria-label={group.label} style={{ '--rows': rows, '--columns': columns }}>
    {keys.map(({ key, x, y, width, height }) => {
      const value = valueOf(key)
      const cap = capOf(key, family, names)
      // A phone game gets another key than the cap says: 「Enter」 is its 「确认」.
      const becomes = value && value !== key ? targetLabel(family, value) : ''
      return <button type="button" key={key} disabled={!value} aria-pressed={current ? value === current : undefined}
        aria-label={[/^[a-z]/.test(key) ? cap : controlName(key, names), becomes && becomes !== cap ? `即${becomes}` : ''].filter(Boolean).join('，')}
        style={{ '--x': x, '--y': y, '--w': width, '--h': height }} onClick={() => onPick(value)}>
        <span>{cap}</span>{becomes && becomes !== cap && <small>{becomes}</small>}
      </button>
    })}
  </div>
}

/** A sheet with the native keyboards, one tab each, the one with the current key first on screen. */
function KeyPicker({ open, title, hint, groups, family, names, current = null, valueOf, onPick, onClose, getContainer, children }) {
  const [tab, setTab] = useState(groups[0].id)
  useEffect(() => {
    if (!open) return
    const holding = groups.find(({ rows }) => current && rows.flat().some(([key]) => key === current))
    setTab((holding || groups[0]).id)
  }, [open, current])
  const group = groups.find(({ id }) => id === tab) || groups[0]
  // What it asked stays on it while it slides away.
  const asked = useRef({})
  if (open) asked.current = { title, children }
  return <Sheet open={open} label={title} onClose={onClose} className="keyPickerPopup" getContainer={getContainer}>
    <div className="keyPicker">
      <header className="sheetHead"><strong>{asked.current.title}</strong><Button size="small" fill="none" onClick={onClose}>关闭</Button></header>
      {hint && <p className="sheetNote">{hint}</p>}
      {asked.current.children}
      <div className="keyPickerTabs" role="group" aria-label="选择键盘">
        {groups.map(({ id, label }) => <button type="button" key={id} aria-pressed={id === group.id} onClick={() => setTab(id)}>{label}</button>)}
      </div>
      <NativeKeyboard group={group} family={family} names={names} current={current} valueOf={valueOf} onPick={onPick} />
    </div>
  </Sheet>
}

/** Picks the key of the game that something presses. `bindings`: a phone's keyboard defaults, which say what each key of a
 *  computer keyboard is on a phone. */
export function TargetPicker({ family, bindings, hint, ...rest }) {
  const valueOf = (key) => (family === 'flash' || family === 'libretro' || /^[a-z]/.test(key) ? key : bindings[key] || null)
  return <KeyPicker {...rest} family={family} groups={targetGroups(family)} valueOf={valueOf}
    hint={hint || (family === 'phone' ? 'Java 游戏和冒泡游戏只认九宫格上的键；其他键盘的键会换成对应的那一个，灰色的键它收不到。' : '')} />
}

/** Picks a key or button of a device that is not at hand. */
export const ControlPicker = (props) => <KeyPicker {...props} groups={CONTROL_GROUPS} valueOf={(key) => key} />
