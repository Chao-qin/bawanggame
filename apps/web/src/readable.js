import { reportError } from './error-reporting.js'

const forPlayers = (error) => /\p{Script=Han}/u.test(error?.message || '')

/** An error's own message when it is one for players; the ones of browsers, the server and parsers are not. */
export const readable = (error, fallback) => (forPlayers(error) ? error.message : fallback)

/** The same where nothing else reports the error: what the player is not shown is. */
export function explain(error, fallback, context) {
  if (!forPlayers(error) || error.cause) reportError(error, { kind: 'handled', context })
  return readable(error, fallback)
}
