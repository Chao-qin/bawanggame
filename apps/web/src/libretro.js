// The libretro platform runs EmulatorJS in a same-origin runner frame. The app owns the battery save and save state,
// so a reload or a different device does not start with an empty cartridge.
export const LIBRETRO_SRAM_PREFIX = 'xiaochao.libretro.sram.'
export const LIBRETRO_STATE_PREFIX = 'xiaochao.libretro.state.'
export const LIBRETRO_AT_PREFIX = 'xiaochao.libretro.at.'
export const LIBRETRO_NAME_PREFIX = 'xiaochao.libretro.name.'

export function libretroFile(file) {
  if (typeof file !== 'string' || !file || file.startsWith('/') || file.includes('\\') || file.includes('..')) return null
  if (!/^[\w.-]+\.(nes|fds|unf|gb|gbc|gba)$/i.test(file)) return null
  return file
}

/** A stored local record id is a generated id rather than a catalogue file name. */
function localRecordId(value) {
  const id = String(value || '')
  return /^[A-Za-z0-9._-]{1,120}$/.test(id) ? id : null
}

/** The storage identity of a game's saves: catalogue games keep their file name (existing saves stay readable),
 *  local imports and store downloads use their record id so equal file names never share a save. */
export function libretroSaveKey(gameOrFile) {
  if (typeof gameOrFile === 'string') return libretroFile(gameOrFile) || ''
  if (!gameOrFile) return ''
  if (gameOrFile.local === true) {
    const id = localRecordId(gameOrFile.file)
    return id ? `local:${id}` : ''
  }
  return libretroFile(gameOrFile.file) || ''
}

export function libretroRunnerUrl(gameOrFile, options = {}) {
  if (typeof gameOrFile === 'string') {
    const safe = libretroFile(gameOrFile)
    if (!safe) return null
    const params = new URLSearchParams({ game: safe })
    if (options.sync === true) params.set('sync', '1')
    return `/libretro-runner.html?${params.toString()}`
  }
  const game = gameOrFile || {}
  const local = game.local === true
  const safe = local ? localRecordId(game.file) : libretroFile(game.file)
  if (!safe) return null
  const params = new URLSearchParams({ game: safe })
  if (local) {
    const romUrl = String(options.romUrl || '')
    if (!/^(blob:|https?:|\/)/.test(romUrl)) return null
    params.set('rom', romUrl)
    const saveKey = options.saveKey || libretroSaveKey(game)
    if (!saveKey) return null
    params.set('key', saveKey)
    const system = options.system || game.system
    if (system) params.set('system', String(system))
  }
  if (options.sync === true) params.set('sync', '1')
  return `/libretro-runner.html?${params.toString()}`
}

export function libretroSramKey(key) {
  return `${LIBRETRO_SRAM_PREFIX}${key}`
}

export function libretroStateKey(key) {
  return `${LIBRETRO_STATE_PREFIX}${key}`
}

export function libretroAtKey(key) {
  return `${LIBRETRO_AT_PREFIX}${key}`
}

export function libretroNameKey(key) {
  return `${LIBRETRO_NAME_PREFIX}${key}`
}

/** Whether this document was opened by a browser reload. A reload starts the game afresh from its battery save instead
 *  of restoring the automatic quick state, which is the snapshot that can leave some games on a blank picture. */
export function isPageReload(win = globalThis) {
  try {
    const entry = win?.performance?.getEntriesByType?.('navigation')?.[0]
    return entry?.type === 'reload'
  } catch { return false }
}

export function readLibretroMessage(data) {
  if (!data || data.source !== 'xiaochao-libretro' || typeof data.type !== 'string') return null
  if (data.type !== 'ready' && data.type !== 'sram' && data.type !== 'state' && data.type !== 'sync') return null
  return { type: data.type, payload: data.payload }
}
