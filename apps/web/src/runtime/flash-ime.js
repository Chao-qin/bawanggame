// Ruffle opens the system IME by focusing its hidden text input. The Flash player lets that happen only
// after a real tap on the picture; gamepad presses and on-screen keys reach the movie as keyboard events
// and must not pull the IME up. Keeping the decision here lets the windows be tested without Ruffle.

/** A tap may open the IME for this long; a later focus is treated as game input. */
export const IME_TAP_WINDOW_MS = 800
/** Ruffle's own focus retries within this window are not fought, which would spin blur/focus. */
export const IME_BLUR_COOLDOWN_MS = 200

/** A tap on the picture, with no sheet over it, asks for text input for the tap window. */
export function tapAllowsIme({ covered = false, pointerAt = null, now = 0 } = {}) {
  return !covered && pointerAt != null && now - pointerAt < IME_TAP_WINDOW_MS
}

/** Whether a focus of Ruffle's text input must be handed back to the player. A sheet has the keyboard,
 *  a recent tap asked for text input, and Ruffle's own retry after a blur is left alone. `pointerAt` is
 *  null until a tap happens, so page-load time is never mistaken for one. */
export function shouldBlurImeFocus({ covered = false, pointerAt = null, blurredAt = null, now = 0 } = {}) {
  if (covered) return false
  if (tapAllowsIme({ pointerAt, now })) return false
  if (blurredAt != null && now - blurredAt < IME_BLUR_COOLDOWN_MS) return false
  return true
}
