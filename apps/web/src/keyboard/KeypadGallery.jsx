import { Fold } from '../components/Fold.jsx'
import { KeypadSettingsFields, keypadOf, keypadStyleGroups, styleHint } from '../runtime/KeypadSettingsFields.jsx'
import { useKeypadPrefs } from '../runtime/RuntimeKeypad.jsx'
import { KeyboardCanvas } from './KeyboardCanvas.jsx'
import { layoutSize } from './layouts.js'
import { CLASSIC_KEYPAD, familyLayout, KEYBOARD_FAMILIES, keypadLayout } from './system.js'

/** A keyboard, drawn for display only (portrait, as a game shows it below the picture). */
function KeypadPreview({ id, family }) {
  const raw = keypadLayout(id, 'portrait')
  const layout = raw && familyLayout(family, id, raw)
  const size = layout && layoutSize(layout)
  return <div className="keypadCardPreview" aria-hidden="true">
    {layout
      ? <div className="keyboardSystemKeypad" style={{ '--keypad-ratio': size.width / size.height }}><KeyboardCanvas layout={layout} accessibleLabel={`${keypadOf(id).name}预览`} /></div>
      : <span>{CLASSIC_KEYPAD.name}只在游戏中显示</span>}
  </div>
}

/** The styles of one group, as cards that are themselves the choice: the whole card is the button. The name and hint
 *  are its accessible name and description, so a screen reader reads both; the state is `aria-pressed`. */
function StyleGrid({ ids, prefs, family, onPick, label }) {
  return <div className="keypadStyleGroup">
    {label && <h4>{label}</h4>}
    <ul className="keypadGallery" aria-label={label || `${KEYBOARD_FAMILIES[family].runtimeLabel}的屏幕键盘`}>
      {ids.map((id) => {
        const used = id === prefs.style
        const nameId = `keypad-name-${family}-${id}`
        const hintId = `keypad-hint-${family}-${id}`
        return <li key={id}>
          <button type="button" className="keypadCard" data-active={used || undefined} aria-pressed={used}
            aria-labelledby={nameId} aria-describedby={hintId} onClick={() => onPick(id)}>
            <KeypadPreview id={id} family={family} />
            <span className="keypadCardText"><strong id={nameId}>{keypadOf(id).name}</strong><small id={hintId}>{styleHint(family, id)}</small></span>
            <span className="keypadCardState" aria-hidden="true">{used ? '使用中' : '使用'}</span>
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
  const pick = (style) => update({ style })
  const groups = keypadStyleGroups(family)
  return <>
    <section className="keyboardSystemSection" aria-label="显示设置">
      <h3>显示设置</h3>
      <KeypadSettingsFields family={family} styles={false} />
    </section>
    <section className="keyboardSystemSection" aria-label="键盘样式">
      <h3>键盘样式</h3>
      <p className="keyboardSystemNote">正在使用「{keypadOf(prefs.style)?.name}」。点一个键盘即可切换；方案里另外指定了键盘的，以方案为准。</p>
      {groups.map((group) => group.id === 'computer'
        // A phone player rarely wants a 60%/TKL layout; keep them, but out of the first screen.
        ? <Fold key={group.id} className="keypadStyleFold" title={group.label} meta={`${group.styles.length} 种`}>
          <StyleGrid ids={group.styles} prefs={prefs} family={family} onPick={pick} />
        </Fold>
        : <StyleGrid key={group.id} ids={group.styles} prefs={prefs} family={family} onPick={pick}
          label={group.label || `${runtimeLabel}可以用的键盘`} />)}
    </section>
    <p className="keyboardSystemNote">屏幕方向、画面缩放和单个游戏的键位，在游戏顶栏的「设置」里调整。</p>
  </>
}
