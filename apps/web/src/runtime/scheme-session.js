import { createContext, useCallback, useEffect, useMemo, useState } from 'react'
import { addChord, createScheme, freeName, matchingSchemes, newSchemeId, removeScheme, resetScheme, saveScheme, schemeGame, selectScheme } from '../keyboard/schemes.js'
import { engineDefaults, useActiveScheme } from '../keyboard/scheme-hooks.js'

/** The running game's key scheme session (useSchemeSession), or null outside a game. */
export const SchemeContext = createContext(null)

/**
 * The key schemes of the game being played: the one in use, the ones it can switch to, and the changes the player
 * makes while playing. `error` says what could not be saved, `failures` counts the times. Null for a runtime without a key system.
 */
export function useSchemeSession(game, orientation) {
  const [failure, setFailure] = useState({ error: '', failures: 0 })
  const setError = useCallback((error) => setFailure((last) => (
    error ? { error, failures: last.failures + 1 } : last.error ? { ...last, error } : last)), [])
  const [capture, setCapture] = useState(null)
  const gameId = schemeGame(game)
  const gameName = game.name || game.file
  const { family, scheme, triggers, controller } = useActiveScheme({ runtime: game.kind, game: gameId, gameName, orientation, onError: setError })

  useEffect(() => () => setCapture(null), [controller])

  const session = useMemo(() => {
    if (!scheme) return null
    const context = { runtime: game.kind, game: gameId, orientation }
    const keep = (result) => {
      setError(result.error)
      return result.ok
    }
    return {
      family,
      forcePinned: true,
      game: gameId,
      scheme,
      triggers,
      capture,
      ...failure,
      ready: Boolean(controller && triggers),
      schemes: matchingSchemes(context),
      select: (id) => keep(selectScheme(context, id)),
      keep,
      update: (patch) => keep(saveScheme({ ...scheme, ...patch })),
      reset: () => keep(resetScheme(scheme.id)),
      remove: (id) => keep(removeScheme(id)),
      create: (templateId) => {
        const result = createScheme({ runtime: game.kind, game: gameId, gameName, orientation: null }, templateId, engineDefaults(family))
        return keep(result) && keep(selectScheme(context, result.scheme.id))
      },
      // The scheme in use, as one of this game's own.
      fork: () => {
        const result = saveScheme({ ...scheme, id: newSchemeId(), name: freeName(gameName), game: gameId, gameName })
        return keep(result) && keep(selectScheme(context, result.scheme.id))
      },
      startCapture: (action) => {
        if (!controller) return
        setError('')
        setCapture({ action, controls: [] })
        controller.captureChord((controls) => {
          setCapture(null)
          // For the scheme it was started in: turning the screen meanwhile may have switched to another one.
          keep(addChord(scheme.id, action, controls, engineDefaults(family)))
        }, (controls) => setCapture({ action, controls }))
      },
      addControl: (action, control) => keep(addChord(scheme.id, action, [control], engineDefaults(family))),
      cancelCapture: () => {
        controller?.cancelCapture()
        setCapture(null)
      },
    }
  }, [scheme, triggers, family, controller, capture, failure, setError, game.kind, gameId, gameName, orientation])
  return session
}
