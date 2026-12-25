import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { migrateLegacyBindings, resolveScheme, SCHEMES_EVENT, SCHEMES_KEY } from './schemes.js'
import { connectedPads, familyForRuntime, gamepadWindows } from './system.js'
import { LIBRETRO_DEFAULT_TRIGGERS } from './libretro-input.js'

/** A number that changes with the stored schemes, in this document or another one (the runtime frame, another tab). */
export function useSchemesVersion() {
  const [version, setVersion] = useState(0)
  useEffect(() => {
    const changed = () => setVersion((value) => value + 1)
    const stored = (event) => { if (event.key === null || event.key === SCHEMES_KEY) changed() }
    window.addEventListener(SCHEMES_EVENT, changed)
    window.addEventListener('storage', stored)
    return () => {
      window.removeEventListener(SCHEMES_EVENT, changed)
      window.removeEventListener('storage', stored)
    }
  }, [])
  return version
}

/** The connected gamepads, as of the last connect or disconnect. */
export function useConnectedPads() {
  const [pads, setPads] = useState(() => connectedPads())
  useEffect(() => {
    const sync = () => setPads(connectedPads())
    const windows = gamepadWindows(window)
    sync()
    for (const win of windows) {
      win.addEventListener('gamepadconnected', sync)
      win.addEventListener('gamepaddisconnected', sync)
    }
    return () => {
      for (const win of windows) {
        win.removeEventListener('gamepadconnected', sync)
        win.removeEventListener('gamepaddisconnected', sync)
      }
    }
  }, [])
  return pads
}

/** How controls are named for a family: by what is printed on a controller the browser could identify. */
export function useControlNames(family) {
  const pads = useConnectedPads()
  const standard = !pads.length || pads.some((pad) => pad.mapping === 'standard')
  return useMemo(() => ({ family, standard }), [family, standard])
}

/** The engine's default bindings of a family; null until its script has run in this document. */
export const engineDefaults = (family) => window.InputMapping?.family(family).defaults || null

/** The running runtime's input controller, or null. */
function useInputController() {
  const [controller, setController] = useState(null)
  useEffect(() => {
    const sync = () => setController(window.__XIAOCHAO_INPUT_CONTROLLER__ || null)
    sync()
    window.addEventListener('xiaochao:inputcontroller', sync)
    return () => window.removeEventListener('xiaochao:inputcontroller', sync)
  }, [])
  return controller
}

/**
 * The scheme a game uses in an orientation, applied to its input controller: before the runtime creates one
 * (window.__XIAOCHAO_INPUT_PROFILE__), when it appears and whenever the scheme changes. The game's own mapping from
 * before schemes becomes a scheme once. `runtime` without a keyboard family: no scheme, nothing applied.
 */
export function useActiveScheme({ runtime, game, gameName, orientation, onError }) {
  const family = familyForRuntime(runtime)?.id || null
  const version = useSchemesVersion()
  const controller = useInputController()
  const scheme = useMemo(() => (family ? resolveScheme({ runtime, game, orientation }) : null), [version, family, runtime, game, orientation])
  // The defaults are read once the controller is in state: a render that saw the engine's script arrive by itself would
  // not be a pure function of state, and React drops the effects of such a render.
  const applied = JSON.stringify(scheme?.triggers || (scheme && runtime === 'libretro' ? LIBRETRO_DEFAULT_TRIGGERS : scheme && controller ? engineDefaults(family).triggers : null))
  const triggers = useMemo(() => JSON.parse(applied), [applied])

  useLayoutEffect(() => {
    if (!triggers) return undefined
    window.__XIAOCHAO_INPUT_PROFILE__ = { triggers }
    return () => { delete window.__XIAOCHAO_INPUT_PROFILE__ }
  }, [triggers])
  useEffect(() => {
    if (controller && triggers) controller.setTriggers(triggers)
  }, [controller, triggers])
  useEffect(() => {
    const legacy = scheme ? controller?.legacyBindings() : null
    if (!legacy) return
    const result = migrateLegacyBindings({ runtime, game, gameName }, legacy, engineDefaults(family))
    if (result.ok) controller.dropLegacyBindings()
    else onError(result.error)
  }, [controller])

  return { family, scheme, triggers, controller }
}
