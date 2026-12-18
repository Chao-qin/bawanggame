// Privacy choices that change behaviour, not just words: anonymous usage reporting can be turned off.
export const ANALYTICS_KEY = 'xiaochao.analytics.v1'
export const PRIVACY_EVENT = 'xiaochao:privacy'

/** Reporting is on unless the player turned it off; a storage failure must not silently switch it on. */
export function readAnalytics(storage = globalThis.localStorage) {
  try { return storage?.getItem(ANALYTICS_KEY) !== 'off' } catch { return true }
}

export function writeAnalytics(on, { storage = globalThis.localStorage, win = globalThis.window } = {}) {
  const enabled = on !== false
  try { storage?.setItem(ANALYTICS_KEY, enabled ? 'on' : 'off') } catch {}
  try {
    if (typeof win?.CustomEvent === 'function') win.dispatchEvent(new win.CustomEvent(PRIVACY_EVENT))
    else if (typeof win?.Event === 'function') win.dispatchEvent(new win.Event(PRIVACY_EVENT))
  } catch {}
  return enabled
}