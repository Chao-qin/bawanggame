import { prefersReducedMotion } from '../motion.js'

// Android-style press feedback for every control, installed once. Delegation keeps components from each re-implementing
// a pressed state; the host element only gains `uiRippleHost` for the life of the animation (it sets overflow: hidden).
const HOSTS = 'button, [role="button"], .adm-button, a[data-ripple]'
const LIFETIME = 620

export function rippleHostOf(target) {
  const host = target?.closest?.(HOSTS)
  if (!host) return null
  // A control whose content leaves its own box (the raised 游戏库 disc) cannot clip the ripple; it draws its own
  // pressed state instead.
  if (host.closest?.('[data-ripple="off"]')) return null
  if (host.disabled || host.getAttribute?.('aria-disabled') === 'true') return null
  return host
}

/** Centre and diameter of the ripple for a press at (x, y) inside `rect`; exposed so the geometry is testable. */
export function rippleGeometry(rect, x, y) {
  const size = Math.max(rect.width, rect.height) * 2
  const cx = Number.isFinite(x) ? x : rect.left + rect.width / 2
  const cy = Number.isFinite(y) ? y : rect.top + rect.height / 2
  return { size, left: cx - rect.left - size / 2, top: cy - rect.top - size / 2 }
}

export function reducedMotion(win) {
  // motion.js owns the preference: system setting or the explicit 设置 switch.
  return prefersReducedMotion(win) || win.document?.documentElement?.dataset.motion === 'reduce'
}

export function installRipple(win = globalThis.window) {
  const doc = win?.document
  if (!doc || win.__xiaochaoRipple) return () => {}
  win.__xiaochaoRipple = true
  const live = new Map()

  const cleanup = (host) => {
    const record = live.get(host)
    if (!record) return
    live.delete(host)
    record.span.remove()
    if (!record.again) host.classList.remove('uiRippleHost')
  }

  const onDown = (event) => {
    if (event.button !== undefined && event.button !== 0) return
    const host = rippleHostOf(event.target)
    if (!host || !host.isConnected) return
    const rect = host.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    // Reduced motion keeps the feedback but drops the expanding circle: a short static tint answers the press.
    if (reducedMotion(win)) {
      const flash = doc.createElement('span')
      flash.className = 'uiRipple uiRippleStatic'
      host.classList.add('uiRippleHost')
      host.appendChild(flash)
      win.setTimeout(() => { flash.remove(); host.classList.remove('uiRippleHost') }, 150)
      return
    }
    const { size, left, top } = rippleGeometry(rect, event.clientX, event.clientY)
    const span = doc.createElement('span')
    span.className = 'uiRipple'
    span.style.width = `${size}px`
    span.style.height = `${size}px`
    span.style.left = `${left}px`
    span.style.top = `${top}px`
    host.classList.add('uiRippleHost')
    host.appendChild(span)
    // A second press inside the same host replaces the old ripple but keeps the class until the last one ends.
    const previous = live.get(host)
    if (previous) { previous.again = true; previous.span.remove(); win.clearTimeout(previous.timer) }
    const timer = win.setTimeout(() => cleanup(host), LIFETIME)
    live.set(host, { span, timer, again: false })
    span.addEventListener('animationend', () => cleanup(host), { once: true })
  }

  doc.addEventListener('pointerdown', onDown, { passive: true })
  return () => {
    doc.removeEventListener('pointerdown', onDown)
    for (const host of [...live.keys()]) cleanup(host)
    delete win.__xiaochaoRipple
  }
}