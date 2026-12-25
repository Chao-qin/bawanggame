import { useCallback, useContext, useEffect, useRef } from 'react'
import { flashCodeOf, screenKeyOf, withKeyTargets } from '../keyboard/system.js'
import { keyHaptic } from './haptics.js'
import { SchemeContext } from './scheme-session.js'
import { ScreenKeypad } from './ScreenKeypad.jsx'

const FLASH_KEYPAD_CLASSES = { base: 'flashKeypad', full: 'flashKeypadFull', left: 'flashKeypadNav', right: 'flashKeypadActions' }

/**
 * The Flash on-screen keyboard: any keyboard of the catalog (keyboard/system.js), the gamepad by default. A key presses
 * the keyboard key it carries, or the one the scheme set it to, through the input controller, which the player turns into
 * keyboard events; a key held by two fingers is released only when both lift.
 */
export function FlashKeypad({ input, target, visible, layout, opacity, prefs, update, family = 'flash', mapLayout = null }) {
  // The controller source each finger's key pressed, so it releases the same one even if the scheme changes meanwhile.
  const held = useRef(new Map())
  const session = useContext(SchemeContext)
  const keys = session?.scheme.keys[prefs.style]
  // A captured key is not the game's, and the sheet that comes back needs the focus.
  const capturing = useRef(false)
  capturing.current = Boolean(session?.capture)

  useEffect(() => {
    const releaseAll = () => {
      for (const [source, code] of held.current.values()) input?.release(source, code)
      held.current.clear()
    }
    document.addEventListener('fullscreenchange', releaseAll)
    document.addEventListener('webkitfullscreenchange', releaseAll)
    return () => {
      document.removeEventListener('fullscreenchange', releaseAll)
      document.removeEventListener('webkitfullscreenchange', releaseAll)
      // Hiding the keypad unmounts its keys without calling their pointer release: let go of everything still held.
      releaseAll()
    }
  }, [target, input, visible])

  const transformLayout = useCallback((piece) => (mapLayout ? mapLayout(piece, keys) : withKeyTargets(piece, keys, family)), [keys, mapLayout, family])
  const keyDown = useCallback((unit, pointerId, event) => {
    const code = flashCodeOf(unit)
    if (!target || !input || !code) return
    keyHaptic(event)
    if (!capturing.current) target.focus({ preventScroll: true })
    const id = `${pointerId}:${unit.id}`
    held.current.set(id, [`t9:${id}`, code])
    input.press(`t9:${id}`, code, screenKeyOf(family, unit, code))
  }, [target])
  const keyUp = useCallback((unit, pointerId) => {
    const id = `${pointerId}:${unit.id}`
    const pressed = held.current.get(id)
    if (!pressed) return
    held.current.delete(id)
    input?.release(...pressed)
  }, [])

  if (!target || !visible) return null
  return <ScreenKeypad style={prefs.style} orientation={layout} family={family} prefs={prefs} update={update}
    classes={FLASH_KEYPAD_CLASSES} opacity={opacity} transformLayout={transformLayout} onPress={keyDown} onRelease={keyUp}
    control={family === 'libretro' ? 'libretro-keypad' : 'flash-keypad'} />
}
