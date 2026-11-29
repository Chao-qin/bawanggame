// The app's colour theme: <html data-app-theme="dark|light|retro"> picks the --ui-* palette (mobile-ui.css). index.html
// sets the attribute before the first paint with the same rules; this module keeps it in sync afterwards. (body's
// data-theme belongs to the J2ME runtime's own phone skins.)
import { useSyncExternalStore } from 'react'

export const THEME_KEY = 'xiaochao.theme.v1'
export const THEME_EVENT = 'xiaochao:theme'
export const THEMES = [
  { id: 'system', label: '跟随系统' },
  { id: 'dark', label: '夜潮' },
  { id: 'light', label: '晴滩' },
  { id: 'retro', label: '复古掌机' },
]
const LIGHT_QUERY = '(prefers-color-scheme: light)'

/** The player's choice. One that could not be saved lives on the window; the runtime frame finds it on its parent. */
export function readTheme(win = window) {
  let choice
  try { choice = win.__XIAOCHAO_THEME__ || win.parent.__XIAOCHAO_THEME__ } catch {}
  try { choice ||= win.localStorage.getItem(THEME_KEY) } catch {}
  return THEMES.some(({ id }) => id === choice) ? choice : 'system'
}

export function applyTheme(win = window) {
  const choice = readTheme(win)
  const root = win.document.documentElement
  root.dataset.appTheme = choice === 'system' ? (win.matchMedia?.(LIGHT_QUERY).matches ? 'light' : 'dark') : choice
  const color = win.getComputedStyle(root).getPropertyValue('--ui-background').trim()
  if (color) win.document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color)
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
  const stored = (event) => { if (event.key === THEME_KEY || event.key === null) refresh() }
  refresh()
  win.addEventListener('storage', stored)
  media?.addEventListener?.('change', refresh)
  return () => {
    win.removeEventListener('storage', stored)
    media?.removeEventListener?.('change', refresh)
  }
}

function subscribe(listener) {
  window.addEventListener(THEME_EVENT, listener)
  window.addEventListener('storage', listener)
  return () => {
    window.removeEventListener(THEME_EVENT, listener)
    window.removeEventListener('storage', listener)
  }
}

export function useTheme() {
  return [useSyncExternalStore(subscribe, () => readTheme()), writeTheme]
}
