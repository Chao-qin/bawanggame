// "Install the app" card: browser visitors only, dismissible for good, never inside the shell itself.
export const INSTALL_GUIDE_KEY = 'xiaochao.install-guide.v1'

export function readInstallDismissed(storage = globalThis.localStorage) {
  try { return storage?.getItem(INSTALL_GUIDE_KEY) === 'dismissed' } catch { return false }
}

export function dismissInstallGuide(storage = globalThis.localStorage) {
  try { storage?.setItem(INSTALL_GUIDE_KEY, 'dismissed') } catch {}
}

export function isStandalone(win = globalThis.window) {
  return Boolean(win?.matchMedia?.('(display-mode: standalone)').matches || win?.navigator?.standalone === true)
}

/** The card exists only where installing makes sense: a normal browser tab, not the APK or an installed window. */
export function shouldShowInstallGuide({ embedded = false, standalone = false, dismissed = false } = {}) {
  return !embedded && !standalone && !dismissed
}