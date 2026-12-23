import { useMemo, useRef, useState } from 'react'
import { Button } from 'antd-mobile'
import { CloseOutline } from 'antd-mobile-icons'
import { Fold } from '../components/Fold.jsx'
import { keyUnits } from './hit-test.js'
import { KeyboardCanvas } from './KeyboardCanvas.jsx'
import { layoutSize } from './layouts.js'
import { TargetPicker } from './KeyPicker.jsx'
import { chordName, chordsOf, keyboardBindings, withKeys } from './schemes.js'
import { CLASSIC_KEYPAD, familyLayout, KEYBOARD_FAMILIES, keypadLayout, screenKeyOf, screenKeypad, screenTargetOf, targetLabel, withKeyTargets } from './system.js'
import { TriggerEditor } from './TriggerEditor.jsx'

const PARTS = { up: '轮盘上', down: '轮盘下', left: '轮盘左', right: '轮盘右', center: '轮盘中心' }
// The whole wheel at once.
const WHEELS = {
  flash: [['方向键', ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']], ['W A S D', ['KeyW', 'KeyS', 'KeyA', 'KeyD']]],
  libretro: [['方向键', ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']]],
  phone: [['方向键', ['up', 'down', 'left', 'right']], ['2 4 6 8', ['num2', 'num8', 'num4', 'num6']]],
}

const unitName = (unit) => PARTS[unit.part] || unit.label

/**
 * A scheme's on-screen keyboard as a game draws it: a tap on a key picks what it presses. While a capture runs its keys
 * are captured instead (`capture`: { active, press, release }). `touch`: the running game's touch layout.
 */
export function ScreenKeysEditor({ family, keypad, keys, triggers, defaults, capture, names, onCapture, onRemoveTrigger, touch = null, disabled = false, onChange, getContainer }) {
  const editable = Boolean(screenKeypad(keypad))
  const drawn = editable ? keypad : KEYBOARD_FAMILIES[family].preview
  const targets = editable ? keys[keypad] : null
  const base = useMemo(() => familyLayout(family, drawn, keypadLayout(drawn, 'portrait'), touch, window.TouchLayout?.visualDpad), [family, drawn, touch])
  const layout = useMemo(() => withKeyTargets(base, targets, family), [base, targets, family])
  const bindings = useMemo(() => ({ ...defaults?.keyboard, ...(family === 'phone' ? keyboardBindings(triggers) : null) }), [defaults, triggers, family])
  const targetOf = (unit) => screenTargetOf(family, unit, bindings)
  const own = useMemo(() => new Map(base.keys.flatMap(keyUnits).map((unit) => [unit.id, unit])), [base])
  const size = layoutSize(layout)
  const pressed = useRef(null)
  const [open, setOpen] = useState(null)

  const controlOf = (unit) => (targetOf(unit) ? `screen:${screenKeyOf(family, unit, targetOf(unit))}` : null)
  const down = (unit) => {
    // A captured key is not one to set: the capture is over by the time of the click.
    if (!capture?.active) pressed.current = unit
    else if (controlOf(unit)) capture.press(controlOf(unit))
  }
  const up = (unit) => { if (capture?.active && controlOf(unit)) capture.release(controlOf(unit)) }
  // A click, so that a finger that scrolls the keyboard opens nothing.
  const click = () => {
    const unit = pressed.current
    pressed.current = null
    if (unit && editable && !disabled) {
      const key = own.get(unit.id)
      setOpen(key)
    }
  }
  // A key set to what it presses anyway is not a changed key.
  const set = (patch) => {
    const next = Object.fromEntries(Object.entries(patch).map(([id, target]) => [id, target === targetOf(own.get(id)) ? null : target]))
    onChange(withKeys(keys, keypad, next))
    setOpen(null)
  }
  const wheel = open?.part && open.part !== 'center' ? WHEELS[family] : null
  const changed = Object.entries(targets || {}).filter(([id]) => own.has(id))
  const current = open ? targets?.[open.id] || targetOf(open) : null
  const visibleTargets = new Set(editable ? [...own.values()].map((unit) => targets?.[unit.id] || targetOf(unit)) : [])
  const missingActions = KEYBOARD_FAMILIES[family].actions?.map(([id]) => id).filter((id) => !visibleTargets.has(id))
  const moreInputs = !editable || family === 'flash' || missingActions?.length > 0
  return <div className="screenKeys">
    <div className="screenKeysConsole" data-wide={size.width > 12 || undefined} data-capturing={capture?.active || undefined} onPointerDownCapture={() => { pressed.current = null }}>
      <div className="screenKeysBoard" style={{ '--keypad-ratio': size.width / size.height, '--keypad-units': size.width }} onClick={click}>
        <KeyboardCanvas layout={layout} accessibleLabel={`${screenKeypad(drawn).name}：点一个键，设置它发送什么`} onKeyDown={down} onKeyUp={up} />
      </div>
    </div>
    {!editable && <p className="keyboardSystemNote">{CLASSIC_KEYPAD.name}的键位在游戏的「设置 → 键盘」里调整；换成其他样式，就可以在这里逐个设置。</p>}
    {editable && <ul className="screenKeysLegend" aria-label="当前按键映射">
      {[...own.values()].map((unit) => {
        const target = targets?.[unit.id] || targetOf(unit)
        const physical = target ? chordsOf(triggers, target).filter((chord) => chord.every((key) => !key.startsWith('screen:'))).map((chord) => chordName(chord, names)) : []
        return <li key={unit.id}><button type="button" disabled={disabled} onClick={() => setOpen(unit)}>
          <span>{unitName(unit)}</span><strong>{target ? targetLabel(family, target) : '未映射'}</strong>
          <small>{physical.length ? physical.join(' / ') : family === 'flash' && target ? targetLabel(family, target) : '无实体按键'}</small>
        </button></li>
      })}
    </ul>}
    {changed.length > 0 && <ul className="screenKeysChanged" aria-label="改过的键">
      {changed.map(([id, target]) => <li key={id}>
        <button type="button" disabled={disabled} onClick={() => setOpen(own.get(id))} aria-label={`${unitName(own.get(id))} 发送 ${targetLabel(family, target)}，点按修改`}>
          <kbd className="keyCap">{unitName(own.get(id))}</kbd><i aria-hidden="true">→</i><kbd className="keyCap">{targetLabel(family, target)}</kbd>
        </button>
        <button type="button" className="triggerRemove" disabled={disabled} onClick={() => set({ [id]: null })} aria-label={`恢复 ${unitName(own.get(id))}`}><CloseOutline aria-hidden="true" /></button>
      </li>)}
    </ul>}
    {onCapture && moreInputs && <Fold className="triggerGroup" title="更多实体输入" meta="包含未显示在键盘上的按键">
      <TriggerEditor runtime={family === 'phone' ? 'j2me' : family === 'libretro' ? 'libretro' : 'flash'} triggers={triggers} names={names} disabled={disabled}
        targetFilter={editable && family === 'phone' ? missingActions : null}
        onCapture={onCapture} onRemove={onRemoveTrigger} getContainer={getContainer} />
    </Fold>}
    <TargetPicker open={Boolean(open)} title={open ? `「${unitName(open)}」发送给游戏的键` : ''} family={family} bindings={defaults.keyboard} current={current}
      onPick={(target) => set({ [open.id]: target })} onClose={() => setOpen(null)} getContainer={getContainer}>
      {open && <div className="keyPickerQuick">
        {wheel?.map(([label, codes]) => <Button key={label} size="small" fill="outline"
          onClick={() => set(Object.fromEntries(['up', 'down', 'left', 'right'].map((part, index) => [`${open.keyId}:${part}`, codes[index]])))}>整个轮盘改为 {label}</Button>)}
        {targets?.[open.id] && <Button size="small" fill="outline" onClick={() => set({ [open.id]: null })}>恢复这个键{targetOf(open) ? `（${targetLabel(family, targetOf(open))}）` : ''}</Button>}
      </div>}
      {open && current && onCapture && <section className="keyInputMapping" aria-label="实体输入映射">
        <h3>触发「{targetLabel(family, current)}」的实体按键</h3>
        <TriggerEditor runtime={family === 'phone' ? 'j2me' : family === 'libretro' ? 'libretro' : 'flash'} triggers={triggers} names={names} disabled={disabled}
          targetFilter={[current]} onCapture={(target) => { setOpen(null); onCapture(target) }} onRemove={onRemoveTrigger} getContainer={getContainer} />
      </section>}
    </TargetPicker>
  </div>
}
