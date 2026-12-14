// The app's colour theme: <html data-app-theme="dark|light|retro"> picks the --ui-* palette (mobile-ui.css). index.html
// sets the attribute before the first paint with the same rules; this module keeps it in sync afterwards. (body's
// data-theme belongs to the J2ME runtime's own phone skins.)
export const THEME_KEY = 'xiaochao.theme.v1'
export const THEMES = [
  { id: 'system', label: '跟随系统' },
  { id: 'dark', label: '夜潮' },
  { id: 'light', label: '晴滩' },
  { id: 'retro', label: '复古掌机' },
]
const LIGHT_QUERY = '(prefers-color-scheme: light)'

/** The palette follows the system. The removed header menu could save a manual choice; it is ignored (and cleared by
 *  installTheme) instead of pinning the page to a palette the interface can no longer change. */
export function readTheme() {
  return 'system'
}

export function applyTheme(win = window) {
  const choice = readTheme(win)
  const root = win.document.documentElement
  root.dataset.appTheme = choice === 'system' ? (win.matchMedia?.(LIGHT_QUERY).matches ? 'light' : 'dark') : choice
  const color = win.getComputedStyle(root).getPropertyValue('--ui-background').trim()
  if (color) win.document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color)
}

/** Applies the theme and follows other documents (the runtime frame, other tabs) and the system setting. */
export function installTheme(win = window) {
  // The header's theme menu is gone: drop a saved manual choice so it cannot pin the palette forever.
  try { win.localStorage?.removeItem(THEME_KEY) } catch {}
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
