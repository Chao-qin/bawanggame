// The visible part of every key, as geometry: exactly what KeyboardCanvas draws and hit-test.js presses. KeyboardCanvas
// lays an SVG of these shapes over the canvas and lets pointer events through everywhere else, so a tap that lands
// between keys reaches the game under a floating keypad instead of being swallowed by its rectangular box.
//
// Coordinates are layout units, the same as layouts.js and hit-test.js. `cornerPath` lives here because both the
// drawing and the hit shape need the arc that cuts a corner key's inner corner away.

/** The cut-away corner: an arc concentric with the wheel joins the two inner edges of the key's box. */
export function cornerPath(item) {
  const { x, y, width, height, corner, arc } = item
  const left = corner === 'top-left' || corner === 'bottom-left'
  const top = corner === 'top-left' || corner === 'top-right'
  const outer = { x: left ? x : x + width, y: top ? y : y + height }
  const inner = { x: left ? x + width : x, y: top ? y + height : y }
  const spanX = Math.sqrt(Math.max(0, arc.radius ** 2 - (inner.x - arc.cx) ** 2))
  const spanY = Math.sqrt(Math.max(0, arc.radius ** 2 - (inner.y - arc.cy) ** 2))
  const a = { x: inner.x, y: arc.cy + (top ? -spanX : spanX) }
  const b = { x: arc.cx + (left ? -spanY : spanY), y: inner.y }
  const start = Math.atan2(a.y - arc.cy, a.x - arc.cx)
  const end = Math.atan2(b.y - arc.cy, b.x - arc.cx)
  const anticlockwise = ((end - start + 2 * Math.PI) % (2 * Math.PI)) > Math.PI
  return { outer, inner, a, b, arc, start, end, anticlockwise }
}

// Enough segments that the sampled arc stays within ~0.02 layout units of the real one (the wheel's rim is drawn on
// the canvas, so a hair of slack at the very edge is invisible and still inside hit-test.js's own region).
export const CORNER_ARC_STEPS = 24

const format = (value) => Math.round(value * 1000) / 1000

function arcPoints(arc, start, end, anticlockwise, steps) {
  let delta = end - start
  if (anticlockwise && delta > 0) delta -= Math.PI * 2
  if (!anticlockwise && delta < 0) delta += Math.PI * 2
  return Array.from({ length: steps }, (_, index) => {
    const angle = start + (delta * (index + 1)) / steps
    return [arc.cx + arc.radius * Math.cos(angle), arc.cy + arc.radius * Math.sin(angle)]
  })
}

/** One key's hit region: a rect, the wheel's circle, or the corner block with its arc cut-out. */
export function keyHitShape(key) {
  if (key.shape === 'wheel') {
    return { type: 'circle', cx: key.x + key.width / 2, cy: key.y + key.height / 2, r: Math.min(key.width, key.height) / 2 }
  }
  if (key.shape === 'corner' && key.arc) {
    // The same outline the canvas draws (CornerKeyFace's scene): the two outer edges, then the arc across the inner
    // corner. `outer` is the visible outer corner, so it shares one axis with `inner` on each straight edge.
    const { outer, inner, a, arc, start, end, anticlockwise } = cornerPath(key)
    const d = `M${format(outer.x)} ${format(outer.y)}`
      + `L${format(inner.x)} ${format(outer.y)}`
      + `L${format(a.x)} ${format(a.y)}`
      + arcPoints(arc, start, end, anticlockwise, CORNER_ARC_STEPS).map(([x, y]) => `L${format(x)} ${format(y)}`).join('')
      + `L${format(outer.x)} ${format(inner.y)}Z`
    return { type: 'path', d }
  }
  return { type: 'rect', x: key.x, y: key.y, width: key.width, height: key.height }
}

/** Every key's hit region, in key order. */
export function layoutHitShapes(layout) {
  return layout.keys.map(keyHitShape)
}
