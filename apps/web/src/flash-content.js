// Content identity and device-side game resolution for deterministic Flash rooms. Every peer must run the same SWF
// bytes on the custom Ruffle build, so the signature covers the SWF SHA-256 and that build id.
import { ensureDirectGame } from './direct-play.js'
import { FLASH_GAMES, bundledFlashForStoreCode, matchesBundledFlash } from './flash-games.js'
import { get as getLocalFlash, list as listLocalFlash, sha256Blob } from './localFlash.js'
import { frameSyncContent } from './netplay-frames.js'
import { flashStoreCode } from './share-links.js'

export const FLASH_SYNC_CORE = 'ruffle'
export const FLASH_SYNC_RUNTIME = '0.8.0'
export const FLASH_SYNC_BUILD = 'xiaochao-ruffle-0.8.0-sync-2'

const hashCache = new Map()

async function swfSha256(game) {
  const key = game.local === true ? `local:${game.file}` : `bundled:${game.file}`
  const cached = hashCache.get(key)
  if (cached) return cached
  let hash = ''
  if (game.local === true) {
    const record = await getLocalFlash(game.file)
    hash = /^[0-9a-f]{64}$/i.test(record.sha256 || '') ? record.sha256.toLowerCase() : await sha256Blob(record.data)
  } else {
    const response = await fetch(`/flash/${encodeURIComponent(game.file)}`)
    if (!response.ok) throw new Error('无法读取游戏文件，暂时不能联机')
    hash = await sha256Blob(await response.blob())
  }
  if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error('无法校验游戏文件，暂时不能联机')
  hashCache.set(key, hash)
  return hash
}

function contentFromHash(hash) {
  const content = frameSyncContent({
    system: 'flash', core: FLASH_SYNC_CORE, runtime: FLASH_SYNC_RUNTIME, coreBuild: FLASH_SYNC_BUILD, romSha256: hash,
  })
  if (!content) throw new Error('无法生成游戏内容校验，暂时不能联机')
  return content
}

export async function flashContentFor(game) {
  return contentFromHash(await swfSha256(game))
}

/** The SHA-256 part of a Flash content signature, or ''. */
export function flashSignatureSha(content) {
  const value = String(content || '').split('|')[5] || ''
  return /^[0-9a-f]{64}$/i.test(value) ? value.toLowerCase() : ''
}

/** The content signature and the small room descriptor the server shares with joiners. */
export async function flashRoomDetails(game) {
  const hash = await swfSha256(game)
  const content = contentFromHash(hash)
  const record = game.local === true ? await getLocalFlash(game.file).catch(() => null) : null
  const bundled = record
    ? FLASH_GAMES.find((item) => matchesBundledFlash(item, record))
    : FLASH_GAMES.find((item) => item.file === game.file)
  const storeCode = (record && flashStoreCode(record.sourceUrl)) || bundled?.storeCode || ''
  const file = game.local === true ? (bundled?.file || record?.name || game.file) : game.file
  const name = game.name || record?.name || bundled?.name || file
  return {
    content,
    info: { kind: 'flash', file, name, local: game.local === true, storeCode, sha256: hash },
  }
}

/** Resolve the room's Flash game on this device, installing the store copy when needed, and prove it is the same SWF. */
export async function resolveFlashRoomGame(info) {
  if (!info || info.kind !== 'flash') throw new Error('房间缺少游戏信息，请返回联机大厅重新加入。')
  const targetSha = /^[0-9a-f]{64}$/i.test(info.sha256 || '') ? info.sha256.toLowerCase() : ''
  const label = info.name || 'Flash'
  let records = []
  try { records = (await listLocalFlash()).records } catch { records = [] }
  if (targetSha) {
    const hit = records.find((record) => String(record.sha256 || '').toLowerCase() === targetSha)
    if (hit) {
      const game = { kind: 'flash', file: hit.id, name: hit.name || label, local: true }
      return { game, content: await flashContentFor(game) }
    }
  }
  const bundled = (info.storeCode && bundledFlashForStoreCode(info.storeCode)) || FLASH_GAMES.find((item) => item.file === info.file)
  let game = null
  if (bundled) {
    try {
      const resolved = await ensureDirectGame({ kind: 'flash', file: bundled.file, name: info.name || bundled.name, local: false, src: 'bundled' })
      game = resolved?.local === true
        ? { kind: 'flash', file: resolved.file, name: resolved.name || label, local: true }
        : { kind: 'flash', file: bundled.file, name: info.name || bundled.name, local: false }
    } catch {
      game = { kind: 'flash', file: bundled.file, name: info.name || bundled.name, local: false }
    }
  } else if (info.storeCode) {
    let resolved
    try {
      resolved = await ensureDirectGame({ kind: 'flash', file: info.file, name: label, local: false, src: 'flash', storeCode: info.storeCode })
    } catch (why) {
      throw new Error(why?.code === 'quota_exceeded' ? '本机存储空间不足，无法安装游戏。' : (why?.message || `需要先在本机安装同一款游戏「${label}」。`))
    }
    if (!resolved || resolved.kind !== 'flash') throw new Error(`需要先在本机安装同一款游戏「${label}」，再重新加入房间。`)
    game = resolved.local === true
      ? { kind: 'flash', file: resolved.file, name: resolved.name || label, local: true }
      : { kind: 'flash', file: resolved.file, name: resolved.name || label, local: false }
  } else {
    throw new Error(`需要先在本机安装同一款游戏「${label}」，再重新加入房间。`)
  }
  const content = await flashContentFor(game)
  if (targetSha && flashSignatureSha(content) !== targetSha) throw new Error('本机游戏版本与房间不一致，无法加入')
  return { game, content }
}
