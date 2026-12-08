import { useMemo } from 'react'
import { KeyboardCanvas } from '../keyboard/KeyboardCanvas.jsx'
import { keyBoxes } from '../keyboard/layouts.js'
import { keypadPieces, screenKeypad } from '../keyboard/system.js'
import { effectivePlacement } from './keypad-prefs.js'
import { KeypadPiece } from './KeypadPiece.jsx'

const PART_LABELS = { full: '', wide: '', left: '：左半', right: '：右半' }

/**
 * Any on-screen keyboard of the catalog (keyboard/system.js SCREEN_KEYPADS) for one runtime family: the whole keyboard,
 * or its two halves beside a landscape screen, each a KeypadPiece (docked, or floating and draggable). The family
 * decides what a key does (`onPress` / `onRelease` get KeyboardCanvas's key units) and names the pieces' classes
 * its stylesheet lays out: { base, full, left, right }.
 */
export function ScreenKeypad({ style, orientation, family, prefs, update, classes, opacity, transformLayout, onPress, onRelease, control }) {
  const keypad = screenKeypad(style)
  const floating = effectivePlacement(prefs, family) === 'floating'
  // A floating gamepad splits in portrait too, so each thumb's cluster gets its own corner and its own drag handle.
  const pieces = useMemo(() => keypadPieces(style, orientation, { swap: prefs.swap, splitPortrait: floating })
    .map((item) => {
      const layout = transformLayout ? transformLayout(item.layout) : item.layout
      return { ...item, layout, ...keyBoxes(layout) }
    }), [style, orientation, prefs.swap, floating, transformLayout])
  if (!keypad) return null
  // A wide keyboard has no halves for the landscape side columns: there it always floats (and can be dragged).
  return pieces.map((item) => (
    <KeypadPiece key={item.layout.id} floating={floating || item.part === 'wide'} family={family} piece={item.piece} part={item.part} ratio={item.ratio} keys={item.keys}
      corner={item.corner} prefs={prefs} update={update} classes={classes} opacity={opacity} control={control}>
      <KeyboardCanvas layout={item.layout} accessibleLabel={`${keypad.name}${PART_LABELS[item.part]}`} onKeyDown={onPress} onKeyUp={onRelease} />
    </KeypadPiece>
  ))
}
