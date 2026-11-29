import { createContext, useEffect, useMemo, useRef, useState } from 'react'
import { addTrigger, createScheme, matchingSchemes, newSchemeId, saveScheme, schemeGame, selectScheme } from '../keyboard/schemes.js'
import { engineDefaults, useActiveScheme } from '../keyboard/scheme-hooks.js'

/** The running game's key scheme session (useSchemeSession), or null outside a game. */
export const SchemeContext = createContext(null)

/**
 * The key schemes of the game being played: the one in use, the ones it can switch to, and the changes the player
 * makes while playing. `error` says what could not be saved. Null for a runtime without a key system.
 */
export function useSchemeSession(game, orientation) {
  const [error, setError] = useState('')
  const [capture, setCapture] = useState(null)
  const gameId = schemeGame(game)
  const gameName = game.name || game.file
  const { family, scheme, triggers, controller } = useActiveScheme({ runtime: game.kind, game: gameId, gameName, orientation, onError: setError })
  const latest = useRef(null)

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
      scheme,
      triggers,
      capture,
      error,
      ready: Boolean(controller && triggers),
      schemes: matchingSchemes(context),
      select: (id) => keep(selectScheme(context, id)),
      update: (patch) => keep(saveScheme({ ...scheme, ...patch })),
      create: (templateId) => {
        const result = createScheme({ runtime: game.kind, game: gameId, gameName, orientation: null }, templateId, engineDefaults(family))
        return keep(result) && keep(selectScheme(context, result.scheme.id))
      },
      // The scheme in use, as one of this game's own.
      fork: () => {
        const result = saveScheme({ ...scheme, id: newSchemeId(), name: gameName, game: gameId, gameName })
        return keep(result) && keep(selectScheme(context, result.scheme.id))
      },
      startCapture: (action) => {
        setError('')
        setCapture({ action, controls: [] })
        controller.captureChord((controls) => {
          setCapture(null)
          // The scheme as it is when the capture ends, not as it was when it began.
          latest.current.update({ triggers: addTrigger(latest.current.triggers, action, controls) })
        }, (controls) => setCapture({ action, controls }))
      },
      cancelCapture: () => {
        controller?.cancelCapture()
        setCapture(null)
      },
    }
  }, [scheme, triggers, family, controller, capture, error, game.kind, gameId, gameName, orientation])
  latest.current = session
  return session
}
