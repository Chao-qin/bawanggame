import { useContext } from 'react'
import { Button, Segmented, Selector, Slider, Switch } from 'antd-mobile'
import { ChoiceSelect } from '../components/ChoiceSelect.jsx'
import { Hint } from '../components/Hint.jsx'
import { PickerSelect } from '../components/PickerSelect.jsx'
import { useKeypadPrefs, useTouchLayout } from './RuntimeKeypad.jsx'
import { clampScale, DEFAULT_PLACE, effectiveOpacity, effectivePlacement, KEYPAD_FAMILIES, SCALE_RANGE } from './keypad-prefs.js'
import { before } from '../names.js'
import { SchemeContext } from './scheme-session.js'
import { CLASSIC_KEYPAD, KEYBOARD_FAMILIES, screenKeypad, TOUCH_LAYOUT_STYLES } from '../keyboard/system.js'

export const keypadOf = (id) => screenKeypad(id) || (id === CLASSIC_KEYPAD.id ? CLASSIC_KEYPAD : null)

const styleOptions = (ids) => ids.map((id) => ({ label: keypadOf(id)?.name || id, value: id }))

/** The family's keyboards in the same groups the lobby uses: phone keypads, gamepad-shaped keypads, computer layouts.
 *  A Flash game reads a keyboard, so all of its styles are one group. */
export function keypadStyleGroups(family) {
  const styles = KEYPAD_FAMILIES[family]?.styles || []
  if (family === 'libretro') {
    const consolePads = styles.filter((id) => id.startsWith('retro-'))
    const gamepads = styles.filter((id) => !consolePads.includes(id) && id.startsWith('gamepad'))
    const keyboards = styles.filter((id) => !consolePads.includes(id) && !gamepads.includes(id))
    return [
      { id: 'console', label: '经典主机手柄', styles: consolePads },
      { id: 'gamepad', label: '通用手柄', styles: gamepads },
      { id: 'keyboard', label: '键盘布局', styles: keyboards },
    ].filter((group) => group.styles.length)
  }
  if (family !== 'phone') return [{ id: 'all', label: '', styles }]
  const phone = styles.filter((id) => id === CLASSIC_KEYPAD.id || keypadOf(id)?.values === 'action')
  const gamepad = styles.filter((id) => { const keypad = keypadOf(id); return keypad?.values === 'code' && keypad.split })
  const computer = styles.filter((id) => !phone.includes(id) && !gamepad.includes(id))
  return [
    { id: 'phone', label: '手机键盘', styles: phone },
    { id: 'gamepad', label: '游戏手柄', styles: gamepad },
    { id: 'computer', label: '电脑键盘布局', styles: computer },
  ].filter((group) => group.styles.length)
}

/** One line on the chosen keyboard: its keys, where it sits in landscape and, on a phone, what its keys press. */
export function styleHint(family, id) {
  const keypad = keypadOf(id)
  if (!keypad) return ''
  const where = keypad === CLASSIC_KEYPAD ? ''
    : keypad.splitPortrait ? '浮空时左右分块，贴在画面下角'
      : keypad.split ? '横屏时分列画面两侧' : '横屏时浮在画面下方，可拖动'
  const keys = family !== 'phone' || keypad.values !== 'code' ? ''
    : id === 'gamepad' ? 'A 确认、B 右软键'
      : id === 'gamepad-4' ? 'A 确认、B 右软键、X 左软键、Y 清除'
        : id === 'gamepad-6' ? 'A 确认、B 右软键、X 左软键、Y 清除、开始 返回、选择 *'
          : id === 'dpad-abxy' ? 'A 确认、B 右软键、X 左软键、Y 清除' : '各键按「按键映射」里的键盘映射生效'
  return [keypad.description, where, keys].filter(Boolean).join('；')
}

const PLACEMENT_OPTIONS = [
  { label: '自动', value: 'auto' },
  { label: '嵌入布局', value: 'docked' },
  { label: '浮空', value: 'floating' },
]
const OPACITY_OPTIONS = [
  { label: '自动', value: 'auto' }, { label: '100%', value: '1' }, { label: '80%', value: '0.8' }, { label: '60%', value: '0.6' }, { label: '40%', value: '0.4' },
]
const LAYOUT_OPTIONS = [
  { label: '跟随手机', value: 'auto' },
  { label: '竖屏', value: 'portrait' },
  { label: '横屏', value: 'landscape' },
]
const FIT_OPTIONS = [
  { label: '完整显示', value: 'contain' },
  { label: '宽度撑满', value: 'width' },
  { label: '高度撑满', value: 'height' },
]

function Field({ label, hint, children }) {
  return <div className="runtimeSheetField">
    <div className="inputMappingStatus">{label}{hint ? <Hint>{hint}</Hint> : null}</div>
    {children}
  </div>
}

function SwitchRow({ label, hint, checked, onChange }) {
  return <div className="runtimeSheetSwitch">
    <span>{label}{hint ? <Hint>{hint}</Hint> : null}</span>
    <Switch checked={checked} onChange={onChange} aria-label={label} />
  </div>
}

const pick = (update, key) => ([value]) => value && update({ [key]: value })

/** The on-screen keyboard of one runtime family — shown, style, placement, size, opacity and landscape sides — shared
 *  by the 「键盘」 page and a game's 设置 → 键盘; saved once for every game of the family. `styles`: whether the keyboard is chosen here too. */
export function KeypadSettingsFields({ family = 'phone', styles = true, session = null, schemeOverrides = false, getContainer }) {
  const [prefs, update] = useKeypadPrefs(family, session)
  const floatable = KEYPAD_FAMILIES[family].floating.includes(prefs.style)
  const floating = effectivePlacement(prefs, family) === 'floating'
  const split = Boolean(screenKeypad(prefs.style)?.split)
  // A wide keyboard floats in landscape wherever it is put.
  const floats = floating || screenKeypad(prefs.style)?.split === false
  const opacity = Math.round(effectiveOpacity(prefs, family) * 100)
  const scale = Math.round(prefs.scale * 100)
  const context = useContext(SchemeContext)
  const scheme = session?.scheme || context?.scheme
  const pinned = (key, hint) => (schemeOverrides || session?.forcePinned || scheme?.keypad[key] != null
    ? `由方案「${scheme.name}」决定，修改会存到这个方案里` : hint)
  const styleGroups = keypadStyleGroups(family)
  return <div className="keypadFields">
    {schemeOverrides
      ? <Field label="屏幕键盘" hint={pinned('visible', '')}>
        <Segmented block options={[{ label: '跟随设置', value: 'auto' }, { label: '显示', value: 'show' }, { label: '隐藏', value: 'hide' }]}
          value={scheme?.keypad.visible == null ? 'auto' : scheme.keypad.visible ? 'show' : 'hide'}
          onChange={(value) => update({ visible: value === 'auto' ? null : value === 'show' })} />
      </Field>
      : <SwitchRow label="显示屏幕键盘" hint={pinned('visible', '顶栏的键盘按钮也可以随时显示或隐藏')} checked={prefs.visible} onChange={(value) => update({ visible: value })} />}
    {styles && <Field label="键盘样式" hint={pinned('style', styleHint(family, prefs.style))}>
      <ChoiceSelect title="键盘样式" getContainer={getContainer} value={schemeOverrides ? scheme?.keypad.style || 'auto' : prefs.style}
        groups={[
          ...(schemeOverrides ? [{ id: 'follow', label: '默认', options: [{ label: `跟随设置 · ${keypadOf(prefs.style)?.name || '系统默认'}`, value: 'auto' }] }] : []),
          ...styleGroups.map((group) => ({ id: group.id, label: group.label || '键盘', options: styleOptions(group.styles) })),
        ]}
        onChange={(value) => update({ style: value === 'auto' ? null : value })} />
    </Field>}
    <Field label="键盘位置" hint={!floatable
      ? `${CLASSIC_KEYPAD.name}只能嵌入布局`
      : '自动：四键/六键手柄浮空，其他键盘嵌入。嵌入布局：键盘占用自己的位置，画面不被遮挡。浮空：画面占满舞台，键盘浮在上面；按住键盘上方的拖动键可移动。'}>
      <Selector columns={3} options={PLACEMENT_OPTIONS.map((option) => ({ ...option, disabled: !floatable && option.value !== 'docked' }))}
        value={[floatable ? prefs.placement : 'docked']} onChange={pick(update, 'placement')} />
    </Field>
    {floats && <Field label={`浮空键盘大小 · ${scale}%`} hint="单个键盘可在拖动柄菜单里单独调整大小；拖动这里会重置逐块大小">
      <Slider min={SCALE_RANGE.min * 100} max={SCALE_RANGE.max * 100} step={SCALE_RANGE.step * 100} value={scale}
        onChange={(value) => update({ scale: clampScale(value / 100), scales: {} })} aria-label="浮空键盘大小" />
      <Button size="small" fill="outline" onClick={() => update(DEFAULT_PLACE)}>恢复默认位置和大小</Button>
    </Field>}
    <Field label="透明度" hint={prefs.opacity === 'auto' ? `当前 ${opacity}%：嵌入时不透明，浮空时半透明` : ''}>
      <Selector columns={5} options={OPACITY_OPTIONS} value={[prefs.opacity]} onChange={pick(update, 'opacity')} />
    </Field>
    {split && <SwitchRow label={screenKeypad(prefs.style)?.splitPortrait ? '左右互换' : '横屏左右互换'} hint={prefs.swap ? '方向键在右，其余按键在左' : '方向键在左，其余按键在右'} checked={prefs.swap}
      // The halves' saved positions are measured from their own side, so they start over on the other side; the
      // portrait keypad keeps its place, unless it is a gamepad whose floating pieces swap too.
      onChange={(value) => {
        const portraitSplit = Boolean(screenKeypad(prefs.style)?.splitPortrait)
        update({ swap: value, offsets: Object.fromEntries(Object.entries(prefs.offsets)
          .filter(([piece]) => !piece.startsWith('landscape:') && !(portraitSplit && piece.startsWith('portrait:')))) })
      }} />}
  </div>
}

/** How a family's games use the screen: the layout direction and how the picture fills its box. */
export function DisplaySettingsFields({ family = 'phone', runtime }) {
  const [prefs, update] = useKeypadPrefs(family)
  return <div className="keypadFields">
    <Field label="屏幕方向" hint={`跟随手机：随手机方向切换。竖屏：键盘在画面下方。横屏：键盘在画面两侧。${runtime === 'j2me' ? '「模拟器」里的屏幕方向不是「跟随设备」时，以它为准。' : ''}`}>
      <Selector columns={3} options={LAYOUT_OPTIONS} value={[prefs.layout]} onChange={pick(update, 'layout')} />
    </Field>
    <Field label="画面缩放" hint="完整显示：等比缩放，画面完整。宽度撑满：上下超出部分裁掉。高度撑满：左右超出部分裁掉。">
      <Selector columns={3} options={FIT_OPTIONS} value={[prefs.fit]} onChange={pick(update, 'fit')} />
    </Field>
    <p className="inputMappingStatus">{before('所有', KEYBOARD_FAMILIES[family].runtimeLabel)}共用这些设置。</p>
  </div>
}

const DPAD_OPTIONS = [
  { value: 'standard', label: '标准' },
  { value: 'mirror', label: '左右镜像' },
  { value: 'rotate-cw', label: '顺时针 90°' },
  { value: 'rotate-ccw', label: '逆时针 90°' },
]
const SIDES_OPTIONS = [
  { value: 'swapped', label: '导航键左 / 数字键右' },
  { value: 'standard', label: '数字键左 / 导航键右' },
]
const ACTION_LABELS = {
  up: '↑', down: '↓', left: '←', right: '→', ok: '确认', choice: '软键 1', back: '软键 2', ret: '返回', clear: '清除',
}
const numberLabel = (value) => (value === 'star' ? '*' : value === 'pound' ? '#' : value)
const actionLabel = (action) => ACTION_LABELS[action] || numberLabel(action.replace(/^num/, ''))

/** The running game's own touch layout (runtime/j2me/touch-layout.js): D-pad direction, digit order and what each
 *  key presses. It applies to the T9 and classic keypads; the classic keypad also keeps its landscape sides here. */
export function TouchLayoutFields({ style, active, getContainer }) {
  const layout = useTouchLayout()
  const applies = TOUCH_LAYOUT_STYLES.includes(style)
  if (!active) return null
  if (!applies) return <p className="inputMappingStatus">当前键盘没有可调的键位。换成{screenKeypad('t9').name}或{CLASSIC_KEYPAD.name}后，可以调整方向键朝向、数字键顺序和每个键的功能。</p>
  const adapter = window.__XIAOCHAO_TOUCH_LAYOUT_ADAPTER__
  const touchLayout = window.TouchLayout
  if (!layout || !adapter || !touchLayout) return <p className="inputMappingStatus">游戏启动后可以调整键位。</p>
  const save = (patch) => adapter.save({ ...layout, ...patch })
  const saveNumber = (index, value) => {
    const numbers = layout.numbers.slice()
    const other = numbers.indexOf(value)
    if (other >= 0 && other !== index) numbers[other] = numbers[index]
    numbers[index] = value
    save({ numbers })
  }
  const saveAction = (slot, value) => save({ actions: { ...layout.actions, [slot]: value } })
  const reset = () => {
    adapter.reset()
    // A floating keypad goes back to its own place too (runtime/keypad-prefs.js KEYPAD_RESET_EVENT).
    window.dispatchEvent(new CustomEvent('xiaochao:keypadreset'))
  }
  const numberOptions = touchLayout.numbers.map((value) => ({ value, label: numberLabel(value) }))
  const actionOptions = touchLayout.actions.map((value) => ({ value, label: actionLabel(value) }))
  return <div className="touchLayoutEditor">
    <div className="touchLayoutGrid">
      <div className="touchLayoutField">
        <span>方向键</span>
        <PickerSelect value={layout.dpad} options={DPAD_OPTIONS} onChange={(value) => save({ dpad: value })}
          title="方向键" aria-label="方向键" getContainer={getContainer} />
      </div>
      {style === CLASSIC_KEYPAD.id && <div className="touchLayoutField">
        <span>横屏两侧</span>
        <PickerSelect value={layout.sides} options={SIDES_OPTIONS} onChange={(value) => save({ sides: value })}
          title="横屏两侧" aria-label="横屏两侧" getContainer={getContainer} />
      </div>}
    </div>
    <p className="touchLayoutNote">数字键保持 3×4 网格。选择某个槽位时，已占用的数字会自动交换。</p>
    <div className="touchLayoutNumbers">
      {layout.numbers.map((number, index) => <div className="touchLayoutSlot" key={index}>
        <span>槽位 {index + 1}</span>
        <PickerSelect value={number} options={numberOptions} onChange={(value) => saveNumber(index, value)}
          title={`数字键槽位 ${index + 1}`} aria-label={`数字键槽位 ${index + 1}`} getContainer={getContainer} />
      </div>)}
    </div>
    <div className="touchLayoutActions">
      {touchLayout.slots.map((slot) => <div className="touchLayoutAction" key={slot}>
        <span>{actionLabel(slot)}</span>
        <PickerSelect value={layout.actions[slot] || slot} options={actionOptions} onChange={(value) => saveAction(slot, value)}
          title={`「${actionLabel(slot)}」的功能`} aria-label={`${actionLabel(slot)} 的功能`} getContainer={getContainer} />
      </div>)}
    </div>
    <Button size="small" fill="outline" onClick={reset}>恢复默认触摸布局</Button>
    <p className="touchLayoutNote">浮空键盘的位置和大小同类游戏共用，一并回到默认。</p>
  </div>
}
