// A running game is live state: reloading or closing the page resets the emulator and can lose unsaved progress.
// Browsers only allow a native beforeunload confirmation (its wording is not ours), so our own F5 / Ctrl+R / Cmd+R
// shortcut opens the game's in-app confirmation first; both paths share the guard installed while a player is mounted.
export const GAME_REFRESH_MESSAGE = '当前游戏正在进行。刷新或关闭页面会重置游戏，未保存的进度可能丢失。'
export const GAME_REFRESH_GUARD_CLASS = 'game-refresh-guard'
/** A same-origin game frame (libretro) forwards its focused reload shortcut to the app so the same dialog opens. */
export const GAME_REFRESH_REQUEST_EVENT = 'xiaochao:refresh-request'
const SKIP_KEY = '__XIAOCHAO_ALLOW_UNLOAD__'

export function installGameUnloadGuard(win = globalThis, message = GAME_REFRESH_MESSAGE) {
  if (!win?.addEventListener) return () => {}
  const handler = (event) => {
    if (win[SKIP_KEY]) return undefined
    event.preventDefault()
    event.returnValue = message
    return message
  }
  win.addEventListener('beforeunload', handler)
  const doc = win.document
  doc?.documentElement?.classList?.add(GAME_REFRESH_GUARD_CLASS)
  doc?.body?.classList?.add(GAME_REFRESH_GUARD_CLASS)
  return () => {
    win.removeEventListener('beforeunload', handler)
    doc?.documentElement?.classList?.remove(GAME_REFRESH_GUARD_CLASS)
    doc?.body?.classList?.remove(GAME_REFRESH_GUARD_CLASS)
    try { delete win[SKIP_KEY] } catch { win[SKIP_KEY] = false }
  }
}

/** F5 or Ctrl+R / Cmd+R (including their shifted hard-reload variants); Alt combos stay the browser's. */
export function isReloadShortcut(event) {
  if (!event || event.defaultPrevented || event.altKey) return false
  const key = String(event.key || '').toLowerCase()
  if (key === 'f5') return true
  return Boolean((event.metaKey || event.ctrlKey) && key === 'r')
}

/** An explicit in-app reload (retry after a failure): skip the beforeunload prompt for this navigation. */
export function reloadPage(win = globalThis) {
  try { if (win) win[SKIP_KEY] = true } catch {}
  win?.location?.reload?.()
}
