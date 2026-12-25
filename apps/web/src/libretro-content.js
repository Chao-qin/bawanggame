import { get as getLocalRom } from './localRoms.js'
import { sha256Blob } from './localFlash.js'
import { frameSyncContent } from './netplay-frames.js'

const romHashCache = new Map()
const coreMetaCache = new Map()

async function jsonOrNull(url) {
  try {
    const response = await fetch(url)
    if (!response.ok) return null
    return await response.json()
  } catch { return null }
}

/** Content identity for a classic-console game: system, core, runtime/core build and ROM bytes. Shared by the room
 *  lobby (before the game opens) and the in-game frame-sync handshake so both compute the same signature. */
export async function libretroContentFor(game, system) {
  const core = system === 'nes' ? 'fceumm' : 'mgba'
  let hash = romHashCache.get(game.local ? `local:${game.file}` : `server:${game.file}`)
  if (!hash) {
    let blob
    if (game.local === true) {
      const record = await getLocalRom(game.file)
      hash = /^[0-9a-f]{64}$/i.test(record.sha256 || '') ? record.sha256.toLowerCase() : await sha256Blob(record.data)
    } else {
      const response = await fetch(`/libretro-games/${encodeURIComponent(game.file)}`)
      if (!response.ok) throw new Error('无法读取游戏文件，暂时不能联机')
      blob = await response.blob()
      hash = await sha256Blob(blob)
    }
    romHashCache.set(game.local ? `local:${game.file}` : `server:${game.file}`, hash)
  }
  let meta = coreMetaCache.get(core)
  if (!meta) {
    const [version, report] = await Promise.all([
      jsonOrNull('/emulatorjs/data/version.json'),
      jsonOrNull(`/emulatorjs/data/cores/reports/${core}.json`),
    ])
    meta = { runtime: version?.version || '4.2.3', coreBuild: report?.buildStart || '4.2.3' }
    coreMetaCache.set(core, meta)
  }
  return frameSyncContent({ system, core, runtime: meta.runtime, coreBuild: meta.coreBuild, romSha256: hash })
}
