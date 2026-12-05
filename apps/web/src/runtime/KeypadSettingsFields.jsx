import { useContext, useEffect, useRef } from 'react'
import { Button, Selector, Slider, Switch } from 'antd-mobile'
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
  const where = keypad === CLASSIC_KEYPAD ? '' : keypad.split ? '横屏时分列画面两侧' : '横屏时浮在画面下方，可拖动'
  const keys = family !== 'phone' || keypad.values !== 'code' || id === 'gamepad' ? ''
    : id === 'dpad-abxy' ? 'A 确认、B 右软键、X 左软键、Y 清除' : '各键按「按键映射」里的键盘映射生效'
  return [keypad.description, where, keys].filter(Boolean).join('；')
}

const PLACEMENT_OPTIONS = [{ label: '嵌入布局', value: 'docked' }, { label: '浮空', value: 'floating' }]
const OPACITY_OPTIONS = [
  { label: '自动', value: 'auto' }, { label: '100%', value: '1' }, { label: '80%', value: '0.8' }, { label: '60%', value: '0.6' }, { label: '40%', value: '0.4' },
]
const LAYOUT_OPTIONS = [
  { label: '跟随手机', value: 'auto', description: '随手机方向切换' },
  { label: '竖屏', value: 'portrait', description: '键盘在画面下方' },
  { label: '横屏', value: 'landscape', description: '键盘在画面两侧' },
]
const FIT_OPTIONS = [
  { label: '完整显示', value: 'contain', description: '等比缩放，画面完整' },
  { label: '宽度撑满', value: 'width', description: '上下超出部分裁掉' },
  { label: '高度撑满', value: 'height', description: '左右超出部分裁掉' },
]

function Field({ label, hint, children }) {
  return <div className="runtimeSheetField">
    <div className="inputMappingStatus">{label}{hint ? <small>{hint}</small> : null}</div>
    {children}
  </div>
}

function SwitchRow({ label, hint, checked, onChange }) {
  return <div className="runtimeSheetSwitch">
    <span>{label}{hint ? <small>{hint}</small> : null}</span>
    <Switch checked={checked} onChange={onChange} aria-label={label} />
  </div>
}

const pick = (update, key) => ([value]) => value && update({ [key]: value })

/** The on-screen keyboard of one runtime family — shown, style, placement, size, opacity and landscape sides — shared
 *  by the 「键盘」 page and a game's 设置 → 键盘; saved once for every game of the family. `styles`: whether the keyboard is chosen here too. */
export function KeypadSettingsFields({ family = 'phone', styles = true }) {
  const [prefs, update] = useKeypadPrefs(family)
  const floatable = KEYPAD_FAMILIES[family].floating.includes(prefs.style)
  const floating = effectivePlacement(prefs, family) === 'floating'
  const split = Boolean(screenKeypad(prefs.style)?.split)
  // A wide keyboard floats in landscape wherever it is put.
  const floats = floating || screenKeypad(prefs.style)?.split === false
  const opacity = Math.round(effectiveOpacity(prefs, family) * 100)
  const scale = Math.round(prefs.scale * 100)
  const scheme = useContext(SchemeContext)?.scheme
  const pinned = (key, hint) => (scheme?.keypad[key] == null ? hint : `由方案「${scheme.name}」决定，修改会存到这个方案里`)
  const styleGroups = keypadStyleGroups(family)
  return <div className="keypadFields">
    <SwitchRow label="显示屏幕键盘" hint={pinned('visible', '顶栏的键盘按钮也可以随时显示或隐藏')} checked={prefs.visible} onChange={(value) => update({ visible: value })} />
    {styles && <Field label="键盘样式" hint={pinned('style', styleHint(family, prefs.style))}>
      <div className="keypadStyleSheetGroups">
        {styleGroups.map((group) => <div className="keypadStyleSheetGroup" key={group.id}>
          {group.label && <h4>{group.label}</h4>}
          <Selector columns={3} options={styleOptions(group.styles)} value={[prefs.style]} onChange={pick(update, 'style')} />
        </div>)}
      </div>
    </Field>}
    <Field label="键盘位置" hint={!floatable ? `${CLASSIC_KEYPAD.name}只能嵌入布局` : floating ? '画面占满舞台，键盘浮在上面；按住键盘上方的拖动键，可移到屏幕任何位置' : '键盘占用自己的位置，画面不被遮挡'}>
      <Selector columns={2} options={PLACEMENT_OPTIONS.map((option) => ({ ...option, disabled: !floatable && option.value === 'floating' }))}
        value={[effectivePlacement(prefs, family)]} onChange={pick(update, 'placement')} />
    </Field>
    {floats && <Field label={`浮空键盘大小 · ${scale}%`}>
      <Slider min={SCALE_RANGE.min * 100} max={SCALE_RANGE.max * 100} step={SCALE_RANGE.step * 100} value={scale}
        onChange={(value) => update({ scale: clampScale(value / 100) })} aria-label="浮空键盘大小" />
      <Button size="small" fill="outline" onClick={() => update(DEFAULT_PLACE)}>恢复默认位置和大小</Button>
    </Field>}
    <Field label="透明度" hint={prefs.opacity === 'auto' ? `当前 ${opacity}%：嵌入时不透明，浮空时半透明` : ''}>
      <Selector columns={5} options={OPACITY_OPTIONS} value={[prefs.opacity]} onChange={pick(update, 'opacity')} />
    </Field>
    {split && <SwitchRow label="横屏左右互换" hint={prefs.swap ? '方向键在右，其余按键在左' : '方向键在左，其余按键在右'} checked={prefs.swap}
      // The halves' saved positions are measured from their own side, so they start over on the other side; the
      // portrait keypad keeps its place.
      onChange={(value) => update({ swap: value, offsets: Object.fromEntries(Object.entries(prefs.offsets).filter(([piece]) => !piece.startsWith('landscape:'))) })} />}
  </div>
}

/** How a family's games use the screen: the layout direction and how the picture fills its box. */
export function DisplaySettingsFields({ family = 'phone', runtime }) {
  const [prefs, update] = useKeypadPrefs(family)
  return <div className="keypadFields">
    <Field label="屏幕方向" hint={runtime === 'j2me' ? '「模拟器」里的屏幕方向不是「跟随设备」时，以它为准' : ''}>
      <Selector columns={3} options={LAYOUT_OPTIONS} value={[prefs.layout]} onChange={pick(update, 'layout')} />
    </Field>
    <Field label="画面缩放">
      <Selector columns={3} options={FIT_OPTIONS} value={[prefs.fit]} onChange={pick(update, 'fit')} />
    </Field>
    <p className="inputMappingStatus">{before('所有', KEYBOARD_FAMILIES[family].runtimeLabel)}共用这些设置。</p>
  </div>
}

/** The running game's own touch layout (runtime/j2me/touch-layout.js): D-pad direction, digit order and what each
 *  key presses. It applies to the T9 and classic keypads; the classic keypad also keeps its landscape sides here. */
export function TouchLayoutFields({ style, active }) {
  const host = useRef(null)
  const ready = Boolean(useTouchLayout())
  const applies = TOUCH_LAYOUT_STYLES.includes(style)
  useEffect(() => {
    const node = host.current
    const adapter = window.__XIAOCHAO_TOUCH_LAYOUT_ADAPTER__
    if (!active || !applies || !ready || !node || !adapter || !window.TouchLayout) return undefined
    node.replaceChildren(window.TouchLayout.renderControls(adapter, { sides: style === CLASSIC_KEYPAD.id }))
    return () => node.replaceChildren()
  }, [active, applies, ready, style])
  if (!applies) return <p className="inputMappingStatus">当前键盘没有可调的键位。换成{screenKeypad('t9').name}或{CLASSIC_KEYPAD.name}后，可以调整方向键朝向、数字键顺序和每个键的功能。</p>
  if (!ready) return <p className="inputMappingStatus">游戏启动后可以调整键位。</p>
  return <div ref={host} className="touchLayoutEditor" />
}
