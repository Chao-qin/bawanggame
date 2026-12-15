// Display density and motion are separate from the colour theme: they change spacing and movement, not colour.
export const DENSITY_KEY = 'xiaochao.density.v1'
export const MOTION_KEY = 'xiaochao.motion.v1'
export const DENSITIES = [
  { id: 'comfortable', label: '舒适' },
  { id: 'compact', label: '紧凑' },
]
export const MOTIONS = [
  { id: 'standard', label: '标准' },
  { id: 'reduce', label: '减少' },
]

const oneOf = (list, value, fallback) => (list.some(({ id }) => id === value) ? value : fallback)

export function readDensity(win = globalThis.window) {
  try { return oneOf(DENSITIES, win?.localStorage?.getItem(DENSITY_KEY), 'comfortable') } catch { return 'comfortable' }
}

export function readMotion(win = globalThis.window) {
  try { return oneOf(MOTIONS, win?.localStorage?.getItem(MOTION_KEY), 'standard') } catch { return 'standard' }
}

export function applyPreferences(win = globalThis.window) {
  if (!win?.document?.documentElement) return
  win.document.documentElement.dataset.density = readDensity(win)
  win.document.documentElement.dataset.motion = readMotion(win)
}

export function writeDensity(value, win = globalThis.window) {
  const choice = oneOf(DENSITIES, value, 'comfortable')
  try { win?.localStorage?.setItem(DENSITY_KEY, choice) } catch {}
  if (win?.document?.documentElement) win.document.documentElement.dataset.density = choice
  return choice
}

export function writeMotion(value, win = globalThis.window) {
  const choice = oneOf(MOTIONS, value, 'standard')
  try { win?.localStorage?.setItem(MOTION_KEY, choice) } catch {}
  if (win?.document?.documentElement) win.document.documentElement.dataset.motion = choice
  return choice
}