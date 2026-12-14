// V2 DisplayHost contract. The engine still owns its canvas/iframe; this module owns only the stage geometry and the
// coordinate transform that every runtime's touch/pointer input shares. Keeping it pure makes the scale modes testable
// without a running emulator.
export const DISPLAY_SCALE_MODES = ['integer', 'aspect', 'fit', 'fill', 'custom']
export const DISPLAY_ASPECTS = ['original', '1:1', '4:3', '16:9']
export const DISPLAY_FILTERS = ['nearest', 'linear', 'crt', 'off']
export const DISPLAY_ROTATIONS = [0, 90, 180, 270]

const finite = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback)
const clamp01 = (value) => Math.min(1, Math.max(0, value))

export function aspectRatio(value) {
  if (value === '1:1') return 1
  if (value === '4:3') return 4 / 3
  if (value === '16:9') return 16 / 9
  if (Number.isFinite(Number(value)) && Number(value) > 0) return Number(value)
  return null
}

function baseContent(content, aspect) {
  const width = Math.max(1, finite(content?.width, 1))
  const height = Math.max(1, finite(content?.height, 1))
  const ratio = aspectRatio(aspect)
  return ratio ? { width, height: width / ratio } : { width, height }
}

/**
 * Where the game picture sits inside its container. `container`/`content` are `{width,height}`; `rotation` only swaps
 * the usable axes, the page still rotates the stage with the existing orientation owner.
 */
export function computeDisplayBox({ container, content, mode = 'aspect', aspect = 'original', rotation = 0, custom } = {}) {
  const cw = Math.max(0, finite(container?.width))
  const ch = Math.max(0, finite(container?.height))
  const turned = Math.abs(Math.round(finite(rotation) / 90)) % 2 === 1
  const avail = turned ? { width: ch, height: cw } : { width: cw, height: ch }
  const source = baseContent(content, aspect)
  const ratio = source.width / source.height
  let width = 0
  let height = 0
  switch (mode) {
    case 'integer': {
      const scale = Math.floor(Math.min(avail.width / source.width, avail.height / source.height))
      if (scale >= 1) {
        width = source.width * scale
        height = source.height * scale
      } else {
        // Too large for even 1×: fall back to aspect rather than overflowing the stage.
        const fitted = Math.min(avail.width / source.width, avail.height / source.height)
        width = source.width * fitted
        height = source.height * fitted
      }
      break
    }
    case 'fit':
      width = avail.width
      height = avail.height
      break
    case 'fill': {
      const scale = Math.max(avail.width / source.width, avail.height / source.height)
      width = source.width * scale
      height = source.height * scale
      break
    }
    case 'custom':
      width = Math.max(1, finite(custom?.width, source.width))
      height = Math.max(1, finite(custom?.height, source.height))
      break
    case 'aspect':
    default:
      width = avail.width
      height = width / ratio
      if (height > avail.height) {
        height = avail.height
        width = height * ratio
      }
      break
  }
  const left = finite(custom?.left, (avail.width - width) / 2)
  const top = finite(custom?.top, (avail.height - height) / 2)
  return {
    left,
    top,
    width,
    height,
    scale: source.width ? width / source.width : 1,
    rotation: DISPLAY_ROTATIONS.includes(Number(rotation)) ? Number(rotation) : 0,
    container: { width: cw, height: ch },
    content: source,
    mode: DISPLAY_SCALE_MODES.includes(mode) ? mode : 'aspect',
  }
}

/** Container point -> normalized content point (0..1), including the stage's rotation. */
export function screenToContent(point, box, rotation = box?.rotation || 0) {
  const nx = clamp01((finite(point?.x) - finite(box?.left)) / Math.max(1, finite(box?.width, 1)))
  const ny = clamp01((finite(point?.y) - finite(box?.top)) / Math.max(1, finite(box?.height, 1)))
  switch (((Number(rotation) % 360) + 360) % 360) {
    case 90: return { x: ny, y: 1 - nx }
    case 180: return { x: 1 - nx, y: 1 - ny }
    case 270: return { x: 1 - ny, y: nx }
    default: return { x: nx, y: ny }
  }
}

/** Normalized content point -> container point, the inverse of screenToContent. */
export function contentToScreen(point, box, rotation = box?.rotation || 0) {
  const x = clamp01(finite(point?.x))
  const y = clamp01(finite(point?.y))
  let nx
  let ny
  switch (((Number(rotation) % 360) + 360) % 360) {
    case 90: nx = 1 - y; ny = x; break
    case 180: nx = 1 - x; ny = 1 - y; break
    case 270: nx = y; ny = 1 - x; break
    default: nx = x; ny = y
  }
  return { x: finite(box?.left) + nx * finite(box?.width), y: finite(box?.top) + ny * finite(box?.height) }
}

export function normalizeDisplaySettings(value = {}) {
  return {
    mode: DISPLAY_SCALE_MODES.includes(value.mode) ? value.mode : 'aspect',
    aspect: DISPLAY_ASPECTS.includes(value.aspect) ? value.aspect : 'original',
    filter: DISPLAY_FILTERS.includes(value.filter) ? value.filter : 'nearest',
    rotation: DISPLAY_ROTATIONS.includes(Number(value.rotation)) ? Number(value.rotation) : 0,
    fullscreen: Boolean(value.fullscreen),
  }
}

/**
 * The Flash stage box expressed through the DisplayHost contract. `fit` follows the player's existing choices:
 * contain = aspect, width/height = that axis fills and the other is cropped. The 画面方案 zoom/offset is applied after.
 */
export function flashDisplayBox(fit, container, content, place = { zoom: 1, x: 0, y: 0 }) {
  const cw = finite(container?.width)
  const ch = finite(container?.height)
  const iw = finite(content?.width)
  const ih = finite(content?.height)
  if (!(cw > 0 && ch > 0 && iw > 0 && ih > 0)) return null
  const ratio = iw / ih
  const zoom = Number.isFinite(Number(place.zoom)) ? Number(place.zoom) : 1
  let width
  let height
  if (fit === 'width') {
    width = cw * zoom
    height = width / ratio
  } else if (fit === 'height') {
    height = ch * zoom
    width = height * ratio
  } else {
    const box = computeDisplayBox({ container, content, mode: 'aspect' })
    width = box.width * zoom
    height = box.height * zoom
  }
  const x = Number.isFinite(Number(place.x)) ? Number(place.x) : 0
  const y = Number.isFinite(Number(place.y)) ? Number(place.y) : 0
  return { left: (cw - width) / 2 + x * cw, top: (ch - height) / 2 + y * ch, width, height }
}