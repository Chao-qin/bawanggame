// The app's colour theme: <html data-app-theme="dark|light|retro"> picks the --ui-* palette (mobile-ui.css). index.html
// sets the attribute before the first paint with the same rules; this module keeps it in sync afterwards. (body's
// data-theme belongs to the J2ME runtime's own phone skins.)
import { useSyncExternalStore } from 'react'

export const THEME_KEY = 'xiaochao.theme.v1'
export const GLASS_KEY = 'xiaochao.glass.v1'
export const THEME_EVENT = 'xiaochao:theme'
export const THEMES = [
  { id: 'system', label: '跟随系统' },
  { id: 'dark', label: '夜潮' },
  { id: 'light', label: '晴滩' },
  { id: 'retro', label: '复古掌机' },
  { id: 'amoled', label: '纯黑 AMOLED' },
  { id: 'contrast', label: '高对比' },
]
const LIGHT_QUERY = '(prefers-color-scheme: light)'
const TRANSPARENCY_QUERY = '(prefers-reduced-transparency: reduce)'

/** The player's choice. Saved storage wins; a window/parent flag is the fallback when storage is unavailable. */
export function readTheme(win = window) {
  let choice
  try { choice = win.localStorage.getItem(THEME_KEY) } catch {}
  if (!choice) {
    try { choice = win.__XIAOCHAO_THEME__ || win.parent.__XIAOCHAO_THEME__ } catch {}
  }
  return THEMES.some(({ id }) => id === choice) ? choice : 'system'
}

/** The glass material is on unless the player explicitly turned it off. */
export function readGlass(win = window) {
  let choice
  try { choice = win.localStorage.getItem(GLASS_KEY) } catch {}
  if (!choice) {
    try { choice = win.__XIAOCHAO_GLASS__ || win.parent.__XIAOCHAO_GLASS__ } catch {}
  }
  return choice !== 'off'
}

/** The palette actually on screen: 'system' resolves to light or dark. */
export function resolveTheme(choice, win = window) {
  return choice === 'system' ? (win.matchMedia?.(LIGHT_QUERY).matches ? 'light' : 'dark') : choice
}

/** The system's "reduce transparency" preference is a hard floor: glass never overrides it. */
export function prefersReducedTransparency(win = window) {
  return Boolean(win.matchMedia?.(TRANSPARENCY_QUERY).matches)
}

export function applyTheme(win = window) {
  const root = win.document.documentElement
  root.dataset.appTheme = resolveTheme(readTheme(win), win)
  // High contrast is deliberately opaque: glass over busy art is the thing it exists to remove.
  root.dataset.glass = readTheme(win) === 'contrast' || prefersReducedTransparency(win) ? 'off' : (readGlass(win) ? 'on' : 'off')
  const color = win.getComputedStyle(root).getPropertyValue('--ui-background').trim()
  if (color) win.document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color)
}

/** Turns the glass material on/off without changing the colour theme. */
export function writeGlass(on, win = window) {
  try {
    win.localStorage.setItem(GLASS_KEY, on ? 'on' : 'off')
    delete win.__XIAOCHAO_GLASS__
  } catch {
    win.__XIAOCHAO_GLASS__ = on ? 'on' : 'off'
  }
  applyTheme(win)
  win.dispatchEvent(new win.CustomEvent(THEME_EVENT))
}

export function writeTheme(choice, win = window) {
  try {
    win.localStorage.setItem(THEME_KEY, choice)
    delete win.__XIAOCHAO_THEME__
  } catch {
    win.__XIAOCHAO_THEME__ = choice
  }
  applyTheme(win)
  win.dispatchEvent(new win.CustomEvent(THEME_EVENT))
}

/** Applies the theme and follows other documents (the runtime frame, other tabs) and the system setting. */
export function installTheme(win = window) {
  const media = win.matchMedia?.(LIGHT_QUERY)
  const refresh = () => applyTheme(win)
  const stored = (event) => { if (event.key === THEME_KEY || event.key === GLASS_KEY || event.key === null) refresh() }
  refresh()
  const transparency = win.matchMedia?.(TRANSPARENCY_QUERY)
  win.addEventListener('storage', stored)
  media?.addEventListener?.('change', refresh)
  transparency?.addEventListener?.('change', refresh)
  return () => {
    win.removeEventListener('storage', stored)
    media?.removeEventListener?.('change', refresh)
    transparency?.removeEventListener?.('change', refresh)
  }
}

function subscribe(listener) {
  const media = window.matchMedia?.(LIGHT_QUERY)
  const transparency = window.matchMedia?.(TRANSPARENCY_QUERY)
  window.addEventListener(THEME_EVENT, listener)
  window.addEventListener('storage', listener)
  media?.addEventListener?.('change', listener)
  transparency?.addEventListener?.('change', listener)
  return () => {
    window.removeEventListener(THEME_EVENT, listener)
    window.removeEventListener('storage', listener)
    media?.removeEventListener?.('change', listener)
    transparency?.removeEventListener?.('change', listener)
  }
}

export function useTheme() {
  return [useSyncExternalStore(subscribe, () => readTheme()), writeTheme]
}

export function useGlass() {
  return [useSyncExternalStore(subscribe, () => readGlass()), writeGlass]
}
