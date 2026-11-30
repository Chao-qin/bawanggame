// Where a floating keypad piece may be. Boxes are { left, top, width, height } in the keypad layer (the whole screen):
//   box    the piece as it is laid out, before its scale and its move
//   area   the game's stage, which the piece may leave for the most part but not entirely
export const HANDLE = Object.freeze({ width: 44, height: 32 })
const KEEP = 72

const clamp = (value, min, max) => Math.min(Math.max(value, min), Math.max(min, max))

/** The piece at its own place, at its scale. `origin` as in CSS: '<left|center|right> <center|bottom>'. */
export function scaledBox(box, scale, origin) {
  const [x, y] = origin.split(' ')
  const width = box.width * scale
  const height = box.height * scale
  return {
    left: box.left + (box.width - width) * { left: 0, center: 0.5, right: 1 }[x],
    top: box.top + (box.height - height) * { center: 0.5, bottom: 1 }[y],
    width,
    height,
  }
}

/** The nearest move to `move` ([x, y]) that keeps a piece within reach: a good part of it stays on the stage. */
export function clampMove(move, piece, area) {
  const axis = (value, start, length, areaStart, areaLength) => {
    const keep = Math.min(length, areaLength, Math.max(KEEP, length * 0.4))
    return clamp(value, areaStart + keep - (start + length), areaStart + areaLength - keep - start)
  }
  return [axis(move[0], piece.left, piece.width, area.left, area.width), axis(move[1], piece.top, piece.height, area.top, area.height)]
}

/** Where the handle goes in the layer: above the moved piece's right end, and on the stage wherever the piece is. */
export function handlePlace(move, piece, area) {
  const left = piece.left + move[0]
  const top = piece.top + move[1]
  return {
    left: clamp(left + piece.width - HANDLE.width, area.left, area.left + area.width - HANDLE.width),
    top: clamp(top - HANDLE.height - 4, area.top, area.top + area.height - HANDLE.height),
  }
}
