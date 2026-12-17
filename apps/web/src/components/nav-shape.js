/**
 * The phone bar's silhouette: a rounded strip whose top edge dips into a cradle around the 游戏库 button.
 * The cradle is one continuous path (horizontal at the shoulders, tangent to the semicircle below), so the 1px
 * outline follows the curve instead of meeting it at a corner. Width-tracked at runtime because the bar is
 * full-bleed: a fixed viewBox would stretch the notch on wider phones.
 */
export function navShapePath(width, options = {}) {
  const height = options.height ?? 64
  const radius = options.radius ?? 26
  const gap = options.gap ?? 7
  const lift = options.lift ?? 8
  const cy = options.cy ?? 12
  const n = (value) => Math.round(value * 10) / 10
  const cx = width / 2
  const rn = radius + gap
  const shoulder = rn + 14
  const left = cx - shoulder
  const right = cx + shoulder
  // A window too narrow for the cradle keeps the plain rounded rectangle instead of a broken notch.
  if (width < shoulder * 2 + 48) {
    return `M0 20Q0 0 20 0H${n(width - 20)}Q${n(width)} 0 ${n(width)} 20V${height}H0Z`
  }
  return [
    'M0 20',
    'Q0 0 20 0',
    `H${n(left)}`,
    // Leaves the top edge horizontally, arrives on the cradle vertically: no kink at either end.
    `C${n(left + 8)} 0 ${n(cx - rn)} ${n(cy - lift)} ${n(cx - rn)} ${n(cy)}`,
    `A${n(rn)} ${n(rn)} 0 0 0 ${n(cx + rn)} ${n(cy)}`,
    `C${n(cx + rn)} ${n(cy - lift)} ${n(right - 8)} 0 ${n(right)} 0`,
    `H${n(width - 20)}`,
    `Q${n(width)} 0 ${n(width)} 20`,
    `V${height}`,
    'H0',
    'Z',
  ].join(' ')
}

export const NAV_SHAPE_HEIGHT = 64
export const NAV_FAB_RADIUS = 26
export const NAV_FAB_CENTER_Y = 12