import { Button } from 'antd-mobile'
import { KeypadSettingsFields, keypadOf, styleHint } from '../runtime/KeypadSettingsFields.jsx'
import { KEYPAD_FAMILIES } from '../runtime/keypad-prefs.js'
import { useKeypadPrefs } from '../runtime/RuntimeKeypad.jsx'
import { KeyboardCanvas } from './KeyboardCanvas.jsx'
import { CLASSIC_KEYPAD, KEYBOARD_FAMILIES, keypadPieces } from './system.js'

/** Width / height of a layout's key bounds, so the preview box fits the keys without letterboxing. */
function layoutRatio(keys) {
  const left = Math.min(...keys.map((item) => item.x))
  const top = Math.min(...keys.map((item) => item.y))
  const right = Math.max(...keys.map((item) => item.x + item.width))
  const bottom = Math.max(...keys.map((item) => item.y + item.height))
  return (right - left) / (bottom - top)
}

/** A keyboard, drawn for display only (portrait, as a game shows it below the picture). */
function KeypadPreview({ id }) {
  const layout = keypadPieces(id, 'portrait')[0]?.layout
  return <div className="keypadCardPreview">
    {layout
      ? <div className="keyboardSystemKeypad" style={{ '--keypad-ratio': layoutRatio(layout.keys) }}><KeyboardCanvas layout={layout} accessibleLabel={`${keypadOf(id).name}预览`} /></div>
      : <span>{CLASSIC_KEYPAD.name}只在游戏中显示</span>}
  </div>
}

/** 「键盘」 page → 屏幕键盘: every keyboard a family's games can show, the one in use, and how it is shown. */
export function KeypadGallery({ family }) {
  const [prefs, update] = useKeypadPrefs(family)
  const { runtimeLabel } = KEYBOARD_FAMILIES[family]
  const { styles } = KEYPAD_FAMILIES[family]
  return <>
    <p className="keyboardSystemNote">{runtimeLabel}可以用下面 {styles.length} 种键盘，正在用「{keypadOf(prefs.style)?.name}」。方案里另外指定了键盘的，以方案为准。</p>
    <ul className="keypadGallery" aria-label={`${runtimeLabel}的屏幕键盘`}>
      {styles.map((id) => {
        const used = id === prefs.style
        return <li key={id} className="keypadCard" data-active={used || undefined}>
          <KeypadPreview id={id} />
          <div className="keypadCardText"><strong>{keypadOf(id).name}</strong><small>{styleHint(family, id)}</small></div>
          <Button size="small" color={used ? 'primary' : 'default'} fill={used ? 'solid' : 'outline'} aria-pressed={used} onClick={() => update({ style: id })}
            aria-label={`${used ? '正在使用' : '使用'}${keypadOf(id).name}`}>{used ? '使用中' : '使用'}</Button>
        </li>
      })}
    </ul>
    <section className="keyboardSystemSection" aria-label="显示设置">
      <h3>显示设置</h3>
      <KeypadSettingsFields family={family} styles={false} />
      <p className="keyboardSystemNote">屏幕方向、画面缩放和单个游戏的键位，在游戏顶栏的「设置」里调整。</p>
    </section>
  </>
}
