import { KeypadSettingsFields, keypadOf, styleHint } from '../runtime/KeypadSettingsFields.jsx'
import { KEYPAD_FAMILIES } from '../runtime/keypad-prefs.js'
import { useKeypadPrefs } from '../runtime/RuntimeKeypad.jsx'
import { KeyboardCanvas } from './KeyboardCanvas.jsx'
import { layoutSize } from './layouts.js'
import { CLASSIC_KEYPAD, KEYBOARD_FAMILIES, keypadPieces } from './system.js'

/** A keyboard, drawn for display only (portrait, as a game shows it below the picture). */
function KeypadPreview({ id }) {
  const layout = keypadPieces(id, 'portrait')[0]?.layout
  const size = layout && layoutSize(layout)
  return <div className="keypadCardPreview">
    {layout
      ? <div className="keyboardSystemKeypad" style={{ '--keypad-ratio': size.width / size.height }}><KeyboardCanvas layout={layout} accessibleLabel={`${keypadOf(id).name}预览`} /></div>
      : <span>{CLASSIC_KEYPAD.name}只在游戏中显示</span>}
  </div>
}

/** The styles of one group, as cards that are themselves the choice: the whole card is the button. */
function StyleGrid({ ids, prefs, family, onPick, label }) {
  return <div className="keypadStyleGroup">
    {label && <h4>{label}</h4>}
    <ul className="keypadGallery" aria-label={label || `${KEYBOARD_FAMILIES[family].runtimeLabel}的屏幕键盘`}>
      {ids.map((id) => {
        const used = id === prefs.style
        return <li key={id}>
          <button type="button" className="keypadCard" data-active={used || undefined} aria-pressed={used}
            onClick={() => onPick(id)} aria-label={`${used ? '正在使用' : '使用'}${keypadOf(id).name}`}>
            <KeypadPreview id={id} />
            <span className="keypadCardText"><strong>{keypadOf(id).name}</strong><small>{styleHint(family, id)}</small></span>
            <span className="keypadCardState">{used ? '使用中' : '使用'}</span>
          </button>
        </li>
      })}
    </ul>
  </div>
}

/** 「键盘」 page → 屏幕键盘: how the family's games show a keyboard, and which one, in the order a player needs them:
 *  display first (show, placement, opacity, sides), then the style to use. */
export function KeypadGallery({ family }) {
  const [prefs, update] = useKeypadPrefs(family)
  const { runtimeLabel } = KEYBOARD_FAMILIES[family]
  const { styles } = KEYPAD_FAMILIES[family]
  const pick = (style) => update({ style })
  // On a phone, the drawn phone keypads come first; the computer layouts are the second group. A Flash game reads a
  // keyboard, so all of its styles are one list.
  const phoneStyles = family === 'phone' ? styles.filter((id) => id === CLASSIC_KEYPAD.id || keypadOf(id)?.values === 'action') : []
  const layoutStyles = family === 'phone' ? styles.filter((id) => !phoneStyles.includes(id)) : styles
  return <>
    <section className="keyboardSystemSection" aria-label="显示设置">
      <h3>显示设置</h3>
      <KeypadSettingsFields family={family} styles={false} />
    </section>
    <section className="keyboardSystemSection" aria-label="键盘样式">
      <h3>键盘样式</h3>
      <p className="keyboardSystemNote">正在使用「{keypadOf(prefs.style)?.name}」。点一个键盘即可切换；方案里另外指定了键盘的，以方案为准。</p>
      {family === 'phone'
        ? <>
          <StyleGrid ids={phoneStyles} prefs={prefs} family={family} onPick={pick} label="手机键盘" />
          <StyleGrid ids={layoutStyles} prefs={prefs} family={family} onPick={pick} label="电脑键盘布局" />
        </>
        : <StyleGrid ids={layoutStyles} prefs={prefs} family={family} onPick={pick} label={`${runtimeLabel}可以用的键盘`} />}
    </section>
    <p className="keyboardSystemNote">屏幕方向、画面缩放和单个游戏的键位，在游戏顶栏的「设置」里调整。</p>
  </>
}
