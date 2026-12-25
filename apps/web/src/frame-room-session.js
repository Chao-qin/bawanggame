// The room lobby hands its still-open /__play socket to the game page so a started frame-sync room never drops the
// host or re-approvals. Only one pending handoff exists at a time.
let active = null

export function saveFrameRoomSession(session) {
  if (!session) return
  session.adopted = false
  active = session
}

export function takeFrameRoomSession(game) {
  const session = active
  if (!session || session.adopted) return null
  if (game && session.game && game.file && session.game.file !== game.file) return null
  session.adopted = true
  active = null
  return session
}

/** Whether this player page was opened from a frame-sync room, so the runner can boot in manual-loop mode at once. */
export function hasFrameRoomSession(game) {
  const session = active
  if (!session || session.adopted) return false
  if (game && session.game && game.file && session.game.file !== game.file) return false
  return true
}

export function clearFrameRoomSession() {
  active = null
}
