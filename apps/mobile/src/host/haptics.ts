type HapticMessage = {
  type: string
  payload?: unknown
}

export type VibrationAdapter = {
  vibrate: (duration: number) => void
  cancel: () => void
}

const MAX_GAME_MS = 5000

export function dispatchHapticMessage(message: HapticMessage, vibration: VibrationAdapter): boolean {
  if (message.type !== 'haptic' || typeof message.payload !== 'object' || message.payload === null) return false
  if (!('duration' in message.payload)) return false

  const duration = message.payload.duration
  if (typeof duration !== 'number' || !Number.isFinite(duration)) return false

  if ('game' in message.payload && message.payload.game === true) {
    if (duration > 0) vibration.vibrate(Math.min(MAX_GAME_MS, Math.round(duration)))
    else vibration.cancel()
    return true
  }
  if (duration <= 0) return false

  vibration.vibrate(Math.max(8, Math.min(40, Math.round(duration))))
  return true
}
