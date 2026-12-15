// The framing page and the runtime inside its iframe share one visual contract: while the frame boots or fails, the
// parent page hides the App invitation and the download ball. These names and the reset rule are kept pure so the
// message protocol can be tested without a browser.
export const FRAME_STATUS_FLAGS = Object.freeze({
  runtimeStarting: 'runtimeFrameStarting',
  runtimeFailed: 'runtimeFrameFailed',
})

export function applyFrameStatus(classList, name, active) {
  const flag = FRAME_STATUS_FLAGS[name]
  if (!flag) return null
  // A retry reloads the iframe document, so the old failure flag cannot rely on its React cleanup. The new boot is
  // the first reliable sign that the failure layer is gone; a ready message clears it too.
  if (active && name === 'runtimeStarting') classList.remove('runtimeFrameFailed')
  classList.toggle(flag, Boolean(active))
  return flag
}

export function clearFrameFailure(classList) {
  classList.remove('runtimeFrameFailed')
}