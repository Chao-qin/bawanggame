// "Game not on this device": a save whose local game file is gone. Only the Java library can answer this: a Flash
// save can belong to a bundled/server game that was never in the local store, so it is never called orphaned.
import { j2meStorageId } from './continue-playing.js'
import { list as listLocalFlash } from './localFlash.js'
import { list as listLocalRoms } from './localRoms.js'

const LOCAL_PLATFORMS = new Set(['j2me', 'libretro'])

export function installedKeyFor(kind, file) {
  if (kind === 'j2me') return `j2me:${j2meStorageId(file)}`
  if (kind === 'flash') return `flash:${file}`
  if (kind === 'libretro') return `libretro:local:${file}`
  return ''
}

export function saveKey(row) {
  if (row?.platform === 'j2me') return `j2me:${row.gameKey}`
  if (row?.platform === 'flash') return `flash:${String(row.gameKey || '').replace(/^flash:/, '')}`
  if (row?.platform === 'libretro' && String(row.gameKey || '').startsWith('local:')) return `libretro:${row.gameKey}`
  return ''
}

/** The set of save keys whose game file is still on this device. */
export async function installedGameKeys({ LocalJars = globalThis.LocalJars, listFlash = listLocalFlash, listRoms = listLocalRoms } = {}) {
  const keys = new Set()
  try {
    if (typeof LocalJars?.list === 'function') {
      for (const info of await LocalJars.list()) if (info?.file) keys.add(installedKeyFor('j2me', info.file))
    }
  } catch {}
  try {
    const { records } = await listFlash()
    for (const record of records || []) if (record?.id) keys.add(installedKeyFor('flash', record.id))
  } catch {}
  try {
    const { records } = await listRoms()
    for (const record of records || []) if (record?.id) keys.add(installedKeyFor('libretro', record.id))
  } catch {}
  return keys
}

/** null means "this platform cannot know": server catalogue games and other platforms are not judged missing. */
export function gameMissing(platform, gameKey, installed) {
  if (!LOCAL_PLATFORMS.has(platform) || !(installed instanceof Set)) return null
  if (platform === 'libretro' && !String(gameKey || '').startsWith('local:')) return null
  const key = saveKey({ platform, gameKey })
  return key ? !installed.has(key) : null
}

export function groupMissing(group, installed) {
  return gameMissing(group.platform, group.gameKey, installed) === true
}