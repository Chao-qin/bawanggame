// Where a floating keypad piece may be. Boxes are { left, top, width, height } in the keypad layer (the whole screen):
//   area   the game's stage, which a piece may leave for the most part but not entirely
//   clear  the part of the stage where a handle can be pressed: inside the safe areas, with the toolbar's boxes taken out
import { SCALE_RANGE } from './keypad-prefs.js'

export const HANDLE = Object.freeze({ width: 44, height: 44, gap: 2 })
const KEEP = 72
const KEY_KEEP = 40

const clamp = (value, min, max) => Math.min(Math.max(value, min), Math.max(min, max))

/** A piece's own place, before its scale and its move: at the bottom, or at the side a half belongs to, as large as it can
 *  be. `inset`: { left, right, top, bottom } kept free; `ratio`: width / height of its keys. `corner`: a two-thumb
 *  gamepad piece stands at a bottom corner and can be wider than a landscape side half. Its width is also capped so
 *  that the largest scale still fits between the top and bottom insets: scaling grows upward from the bottom edge. */
export function ownPlace(part, ratio, layer, inset, corner = false) {
  const room = layer.width - inset.left - inset.right
  const half = part === 'left' || part === 'right'
  const heightRoom = layer.height - (inset.top || 0) - inset.bottom
  const width = corner
    ? Math.min(layer.width * (layer.width > layer.height ? 0.3 : 0.46), 340, (heightRoom / SCALE_RANGE.max) * ratio)
    : half
      ? Math.min(layer.width * 0.28, 280, 280 * ratio, layer.height * 0.8 * ratio)
      : Math.min(room, layer.height * 0.46 * ratio, 960)
  const height = width / ratio
  return {
    left: part === 'left' ? inset.left : part === 'right' ? layer.width - inset.right - width : inset.left + (room - width) / 2,
    top: corner || !half ? layer.height - inset.bottom - height : (layer.height - height) / 2,
    width,
    height,
  }
}

/** The piece at its own place, at its scale. It grows from the bottom or the side it stands at; a corner piece keeps
 *  its bottom edge on the bottom, so scaling up moves its top edge up. */
export function scaledBox(box, scale, part, corner = false) {
  const width = box.width * scale
  const height = box.height * scale
  const half = part === 'left' || part === 'right'
  return {
    left: box.left + (box.width - width) * (part === 'left' ? 0 : part === 'right' ? 1 : 0.5),
    top: box.top + (box.height - height) * (corner || !half ? 1 : 0.5),
    width,
    height,
  }
}

// The nearest value to `value` that leaves `keep` of a stretch inside an area.
const reach = (value, start, length, areaStart, areaLength, keep) => clamp(value, areaStart + keep - (start + length), areaStart + areaLength - keep - start)

function reachBox([x, y], box, area, share) {
  const axis = (value, start, length, areaStart, areaLength) => reach(value, start, length, areaStart, areaLength, Math.min(length, areaLength, share(length)))
  return [axis(x, box.left, box.width, area.left, area.width), axis(y, box.top, box.height, area.top, area.height)]
}

/** The nearest move to `move` ([x, y]) that keeps a piece within reach: a good part of it stays on the stage, and at least
 *  one key with it (the box of a piece can have corners without any). `keys`: the keys' boxes as fractions of the piece. */
export function clampMove(move, piece, area, keys = []) {
  const part = reachBox(move, piece, area, (length) => Math.max(KEEP, length * 0.4))
  const moves = keys.map((key) => reachBox(part, {
    left: piece.left + key.left * piece.width, top: piece.top + key.top * piece.height, width: key.width * piece.width, height: key.height * piece.height,
  }, area, () => KEY_KEEP))
  const far = ([x, y]) => Math.hypot(x - part[0], y - part[1])
  return moves.reduce((best, item) => (far(item) < far(best) ? item : best), moves[0] || part)
}

const overlap = (a, b) => a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height

/** Where a piece's handle goes in the layer: above the right end of what is seen of it, clear of `blocked` boxes (the
 *  toolbar, the other piece's handle), else the nearest place that is. */
export function handlePlace(move, piece, clear, blocked = []) {
  const left = clamp(piece.left + move[0] + piece.width - HANDLE.width, clear.left, clear.left + clear.width - HANDLE.width)
  const top = clamp(piece.top + move[1] - HANDLE.height - HANDLE.gap, clear.top, clear.top + clear.height - HANDLE.height)
  const box = (x, y) => ({ left: x, top: y, width: HANDLE.width, height: HANDLE.height })
  const free = ({ left: x, top: y }) => x >= clear.left && x + HANDLE.width <= clear.left + clear.width && y >= clear.top && y + HANDLE.height <= clear.top + clear.height
    && !blocked.some((other) => overlap(box(x, y), other))
  if (free({ left, top })) return { left, top }
  const xs = [left, ...blocked.flatMap((other) => [other.left - HANDLE.width, other.left + other.width])]
  const ys = [top, ...blocked.flatMap((other) => [other.top - HANDLE.height, other.top + other.height])]
  const places = xs.flatMap((x) => ys.map((y) => ({ left: x, top: y }))).filter(free)
  const far = (place) => Math.hypot(place.left - left, place.top - top)
  return places.sort((a, b) => far(a) - far(b))[0] || { left, top }
}
