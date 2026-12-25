// Portable player settings that belong in a save package: theme, glass, input schemes, screen fit, rumble and the
// last shelf. Device identity, notices and the sync code itself stay out.
import { applyTheme, THEME_EVENT } from './theme.js'

export const APP_SETTING_KEYS = [
  'xiaochao.theme.v1',
  'xiaochao.glass.v1',
  'xiaochao.input.schemes.v2',
  'xiaochao.screenPlace.v1',
  'xiaochao.displayHost.v1',
  'xiaochao.rumble.v1',
  'xiaochao-tab',
]

export function readAppSettings(storage = globalThis.localStorage) {
  const settings = {}
  for (const key of APP_SETTING_KEYS) {
    try {
      const value = storage?.getItem(key)
      if (typeof value === 'string') settings[key] = value
    } catch {}
  }
  return settings
}

/** Writes the portable settings back and re-applies the theme; other choices are read on their next surface. */
export function applyAppSettings(settings, { storage = globalThis.localStorage, win = globalThis.window } = {}) {
  if (!settings || typeof settings !== 'object') return 0
  let applied = 0
  for (const key of APP_SETTING_KEYS) {
    const value = settings[key]
    if (typeof value !== 'string') continue
    try {
      storage?.setItem(key, value)
      applied += 1
    } catch {}
  }
  if (applied && win?.document) {
    applyTheme(win)
    win.dispatchEvent(new win.CustomEvent(THEME_EVENT))
  }
  return applied
}