import { Button } from 'antd-mobile'
import { CloseOutline } from 'antd-mobile-icons'
import { createPortal } from 'react-dom'
import { chordKey, chordName, chordParts, chordsOf, conflictsOf } from './schemes.js'
import { actionLabel, controlName, familyForRuntime } from './system.js'
import './schemes.css'

/** One control as the key cap it is printed on, or a chord as joined key caps. */
function Chord({ chord, names }) {
  return <span className="keyChord">
    {chordParts(chord).map((control, index) => <span className="keyChordPart" key={control}>
      {index > 0 && <i aria-hidden="true">+</i>}
      <kbd className="keyCap">{controlName(control, names)}</kbd>
    </span>)}
  </span>
}

/**
 * The keys of one scheme, shared by the 「键盘」 page and a game's 按键映射 tab: one row per virtual key with the
 * controls or combinations that press it, + to capture another and × to remove one.
 */
export function TriggerEditor({ runtime, triggers, names, capturing = '', disabled = false, onCapture, onRemove }) {
  const family = familyForRuntime(runtime)
  return <ul className="triggerEditor">
    {family.actions.map(([action, label]) => {
      const chords = chordsOf(triggers, action)
      const conflicts = chords.map((chord) => [chord, conflictsOf(runtime, triggers, action, chord)]).filter(([, others]) => others.length)
      return <li className="triggerRow" key={action} data-action={action} data-capturing={capturing === action || undefined}>
        <strong className="triggerAction">{label}</strong>
        <div className="triggerChips">
          {chords.map((chord) => {
            const clash = conflicts.some(([item]) => item === chord)
            return <span className="triggerChip" key={chordKey(chord)} data-conflict={clash || undefined}>
              <Chord chord={chord} names={names} />
              <button type="button" className="triggerRemove" disabled={disabled} onClick={() => onRemove(action, chord)}
                aria-label={`从「${label}」移除 ${chordName(chord, names)}`}><CloseOutline aria-hidden="true" /></button>
            </span>
          })}
          {!chords.length && <span className="triggerEmpty">未设置</span>}
        </div>
        <button type="button" className="triggerAdd" disabled={disabled} onClick={() => onCapture(action)} aria-label={`为「${label}」添加按键`}>+</button>
        {conflicts.map(([chord, others]) => <small className="triggerConflict" key={chordKey(chord)}>
          「{chordName(chord, names)}」同时用于「{others.join('」「')}」
        </small>)}
      </li>
    })}
  </ul>
}

/** What a running capture has collected so far, at the top of the screen, clear of the keys on it. `screenKeys`: whether
 *  there are any; `page`: on the 「键盘」 page, whose drawn keys are in the middle. */
export function CaptureHud({ runtime, action, controls, names, onCancel, screenKeys = true, page = false, container = document.body }) {
  const family = familyForRuntime(runtime)
  return createPortal(<div className="captureHud" data-page={page || undefined} role="status">
    <p><strong>「{actionLabel(family.id, action)}」</strong>按住要组合的键，松开即完成</p>
    <div className="captureEcho">
      {controls.length ? <Chord chord={controls} names={names} /> : <span>{screenKeys ? '键盘、手柄或屏幕按键都可以' : '键盘或手柄按键都可以；要用屏幕按键，先显示屏幕键盘'}</span>}
    </div>
    <Button size="small" fill="outline" onClick={onCancel}>取消</Button>
  </div>, container)
}

/** How widely a scheme applies, as chips. `game`: the running game, whose own schemes read 「本游戏」. */
export function SchemeScope({ scheme, game = null, runtimeName }) {
  const combos = Object.values(scheme.triggers || {}).flat().filter((chord) => chord.length > 1).length
  return <span className="schemeChips">
    <span>{runtimeName}</span>
    <span data-strong={scheme.game ? true : undefined}>{!scheme.game ? '所有游戏' : scheme.game === game ? '本游戏' : scheme.gameName}</span>
    {scheme.orientation && <span data-strong>{scheme.orientation === 'portrait' ? '竖屏' : '横屏'}</span>}
    {combos > 0 && <span>组合键 {combos}</span>}
    {scheme.keypad.visible != null && <span>{scheme.keypad.visible ? '显示屏幕键盘' : '隐藏屏幕键盘'}</span>}
  </span>
}

/** Template tiles: what a new scheme starts from. */
export function TemplateTiles({ templates, disabled = false, onPick }) {
  return <div className="templateTiles">
    {templates.map((item) => <button type="button" key={item.id} disabled={disabled} onClick={() => onPick(item.id)}>
      <strong>{item.name}</strong>
      <small>{item.description}</small>
    </button>)}
  </div>
}
