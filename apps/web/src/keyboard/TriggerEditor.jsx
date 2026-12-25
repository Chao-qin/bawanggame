import { useState } from 'react'
import { Button } from 'antd-mobile'
import { Fold } from '../components/Fold.jsx'
import { CloseOutline } from 'antd-mobile-icons'
import { createPortal } from 'react-dom'
import { TargetPicker } from './KeyPicker.jsx'
import { chordKey, chordName, chordParts, chordsOf, conflictsOf, triggerTargets } from './schemes.js'
import { controlName, familyForRuntime, targetLabel } from './system.js'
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

// The phone's 21 actions in three groups, so a long list reads as directions, soft keys and digits instead of one wall.
const PHONE_GROUPS = [
  { id: 'nav', label: '方向键', actions: ['up', 'down', 'left', 'right'] },
  { id: 'soft', label: '功能键', actions: ['ok', 'choice', 'back', 'ret', 'clear'] },
  { id: 'digits', label: '数字键', actions: ['star', 'pound', ...Array.from({ length: 10 }, (_, digit) => `num${digit}`)], fold: true },
]
const CONSOLE_GROUPS = [
  { id: 'dpad', label: '方向键', actions: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'] },
  { id: 'actions', label: '动作键', actions: ['KeyZ', 'KeyX', 'KeyS', 'KeyA'] },
  { id: 'shoulder', label: '肩键', actions: ['KeyQ', 'KeyE'] },
  { id: 'system', label: '功能键', actions: ['KeyV', 'Enter'] },
]

/** One action's row: the key the game receives, what presses it, and + / ×. */
function ActionRow({ action, label, triggers, names, capturing, disabled, runtime, onCapture, onRemove }) {
  const chords = chordsOf(triggers, action)
  const conflicts = chords.map((chord) => [chord, conflictsOf(runtime, triggers, action, chord)]).filter(([, others]) => others.length)
  return <li className="triggerRow" data-action={action} data-capturing={capturing === action || undefined}>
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
}

/**
 * The keys of one scheme, shared by the 「键盘」 page and a game's 按键映射 tab: one row per key of the game with the
 * controls or combinations that press it, + to capture another and × to remove one. A Flash game has every key of a
 * keyboard: its rows are the ones in use, and more are added by picking them. A phone's keys are grouped; its digits
 * fold away until wanted.
 */
export function TriggerEditor({ runtime, triggers, names, capturing = '', disabled = false, onCapture, onRemove, getContainer, targetFilter = null }) {
  const family = familyForRuntime(runtime)
  const targets = targetFilter || triggerTargets(runtime, triggers)
  const [adding, setAdding] = useState(false)
  const groups = family.id === 'libretro'
    ? CONSOLE_GROUPS.map((group) => ({ ...group, items: group.actions.filter((action) => targets.includes(action)) })).filter((group) => group.items.length)
    : family.actions
      ? (() => {
        // A new action this file does not know about still gets a row, in 「其他」 rather than nowhere.
        const known = new Set(PHONE_GROUPS.flatMap((group) => group.actions))
        const rest = targets.filter((action) => !known.has(action))
        return [
          ...PHONE_GROUPS.map((group) => ({ ...group, items: group.actions.filter((action) => targets.includes(action)) })),
          { id: 'other', label: '其他', items: rest },
        ].filter((group) => group.items.length)
      })()
      : [{ id: 'all', label: '', items: targets }]
  const rows = (items) => <ul className="triggerEditor">
    {items.map((action) => <ActionRow key={action} action={action} label={targetLabel(family.id, action)} triggers={triggers} names={names}
      capturing={capturing} disabled={disabled} runtime={runtime} onCapture={onCapture} onRemove={onRemove} />)}
  </ul>
  return <>{groups.map((group) => group.fold
    ? <Fold className="triggerGroup" key={group.id} title={group.label} meta={`${group.items.length} 个键`}>
      {rows(group.items)}
    </Fold>
    : <section className="triggerGroup" key={group.id} aria-label={group.label || undefined}>
      {group.label && <h4>{group.label}</h4>}
      {rows(group.items)}
    </section>)}
  {!family.actions && !targetFilter && <>
    {!targets.length && <p className="inputMappingStatus">还没有设置。手柄按键不起作用，实体键盘直接输入游戏。</p>}
    <button type="button" className="triggerMore" disabled={disabled} onClick={() => setAdding(true)}>＋ 添加一个游戏按键</button>
    <TargetPicker open={adding} title="游戏里的哪个键？" hint="选好之后，再按实体键盘或手柄上用来按它的键。" family={family.id} names={names} onClose={() => setAdding(false)} getContainer={getContainer}
      onPick={(target) => {
        setAdding(false)
        onCapture(target)
      }} />
  </>}
  </>
}

/** What a running capture has collected so far, at the top of the screen, clear of the keys on it. `screenKeys`: whether
 *  there are any; `page`: on the 「键盘」 page, whose drawn keys are in the middle. `onChoose`: picks the key from a list instead. */
export function CaptureHud({ runtime, action, controls, names, onCancel, onChoose, screenKeys = true, page = false, container = document.body }) {
  const family = familyForRuntime(runtime)
  return createPortal(<div className="captureHud" data-page={page || undefined} role="status">
    <p><strong>「{targetLabel(family.id, action)}」</strong>按住要组合的键，松开即完成</p>
    <div className="captureEcho">
      {controls.length ? <Chord chord={controls} names={names} /> : <span>{screenKeys ? '键盘、手柄或屏幕按键都可以' : '键盘或手柄按键都可以；要用屏幕按键，先显示屏幕键盘'}</span>}
    </div>
    <div className="captureActions">
      <Button size="small" fill="outline" onClick={onChoose}>手动选</Button>
      <Button size="small" fill="outline" onClick={onCancel}>取消</Button>
    </div>
  </div>, container)
}

/** How widely a scheme applies, as chips. `game`: the running game, whose own schemes read 「本游戏」. */
export function SchemeScope({ scheme, game = null, runtimeName }) {
  const combos = Object.values(scheme.triggers || {}).flat().filter((chord) => chord.length > 1).length
  const changed = Object.values(scheme.keys).reduce((sum, keys) => sum + Object.keys(keys).length, 0)
  return <span className="schemeChips">
    <span>{runtimeName}</span>
    <span data-strong={scheme.game ? true : undefined}>{!scheme.game ? '所有游戏' : scheme.game === game ? '本游戏' : scheme.gameName}</span>
    {scheme.orientation && <span data-strong>{scheme.orientation === 'portrait' ? '竖屏' : '横屏'}</span>}
    {changed > 0 && <span>改键 {changed}</span>}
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
