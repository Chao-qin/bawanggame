// The libretro platform runs EmulatorJS in a same-origin runner frame. The app owns the battery save and save state,
// so a reload or a different device does not start with an empty cartridge.
export const LIBRETRO_SRAM_PREFIX = 'xiaochao.libretro.sram.'
export const LIBRETRO_STATE_PREFIX = 'xiaochao.libretro.state.'
export const LIBRETRO_AT_PREFIX = 'xiaochao.libretro.at.'

export function libretroFile(file) {
  if (typeof file !== 'string' || !file || file.startsWith('/') || file.includes('\\') || file.includes('..')) return null
  if (!/^[\w.-]+\.(nes|fds|unf|sfc|smc|gb|gbc|gba|md|gen|sms|gg)$/i.test(file)) return null
  return file
}

export function libretroRunnerUrl(file) {
  const safe = libretroFile(file)
  return safe ? `/libretro-runner.html?game=${encodeURIComponent(safe)}` : null
}

export function libretroSramKey(file) {
  return `${LIBRETRO_SRAM_PREFIX}${file}`
}

export function libretroStateKey(file) {
  return `${LIBRETRO_STATE_PREFIX}${file}`
}

export function libretroAtKey(file) {
  return `${LIBRETRO_AT_PREFIX}${file}`
}

export function readLibretroMessage(data) {
  if (!data || data.source !== 'xiaochao-libretro' || typeof data.type !== 'string') return null
  if (data.type !== 'ready' && data.type !== 'sram' && data.type !== 'state') return null
  return { type: data.type, payload: data.payload }
}