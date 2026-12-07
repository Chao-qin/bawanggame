// The app's motion contract (motion.css): the player's reduced-motion choice reaches JavaScrip-owned scrolling
// through here instead of each caller reading the media query.
export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

export function prefersReducedMotion(win = window) {
  try { return Boolean(win.matchMedia?.(REDUCED_MOTION_QUERY).matches) } catch { return false }
}

/** `behavior` for a programmatic scroll: smooth, unless the player asked for less motion. */
export function scrollBehavior(win = window) {
  return prefersReducedMotion(win) ? 'auto' : 'smooth'
}
