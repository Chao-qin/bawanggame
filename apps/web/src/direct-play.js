// Opening a shared link on a device that does not have the game yet. A link carries its source (the 52java store, a
// Flash store code, or a SWF address); this module downloads and installs the game through the same queue and
// installers the stores use, then hands back the local game to play. Links without a source are never downloaded:
// the caller shows a clear message instead of a runtime failure.
import { fetchArtwork, validArtwork } from './artwork.js'
import { downloads } from './downloads.js'
import { bundledFlashForStoreCode, localCopyOfBundled, matchesBundledFlash } from './flash-games.js'
import { installJar } from './game-install.js'
import { readBlob, withIdleWatch } from './idle.js'
import { localJarName } from './lobby-data.js'
import { addFromUrl, fillArtwork, list as listLocalFlash, normalizedSwfUrl } from './localFlash.js'
import { gameFromRecord, get as getLocalRom } from './localRoms.js'
import { onlineFetch, onlineMode, onlineSourceUrl } from './online.js'
import { directSource, flashStoreCode } from './share-links.js'

// The app host keeps saving the whole file itself within its own two minutes (online.js).
const HOST_DOWNLOAD_MS = 130_000
const J2ME_STORE_ID = /^\d{1,8}$/
const FLASH_STORE_CODE = /^[A-Za-z0-9-]{1,64}$/

function directError(code, message, cause) {
  const error = new Error(message, { cause })
  error.code = code
  return error
}

export function messageOf(error) {
  if (error?.code === 'cancelled') return '下载已取消。'
  if (error?.code === 'direct_link_missing') return '这个链接里的游戏还没有安装，链接里也没有可下载的来源。请回到游戏库重新选择游戏。'
  if (error?.code === 'direct_link_invalid') return '这个链接不完整，无法确认游戏来源。'
  if (error?.code === 'already_installed' || error?.code === 'already_exists') return '这款游戏已经安装在本机，请回到游戏库启动。'
  if (error?.code === 'quota_exceeded') return '本机存储空间不足，无法安装游戏。'
  if (error?.code === 'storage_unavailable' || error?.code === 'storage_blocked') return '本机存储不可用，无法安装游戏。'
  return error?.message || '游戏下载失败，请检查网络后重试。'
}

function localJarList() {
  if (typeof window === 'undefined' || !window.LocalJars?.list) {
    throw directError('storage_unavailable', '本机存储不可用，请重新打开后重试')
  }
  return window.LocalJars.list()
}

function notifyLocalChange() {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('xiaochao:local-change'))
}

async function sha256Hex(blob) {
  try {
    if (typeof crypto === 'undefined' || !crypto.subtle) return ''
    const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
  } catch (_) {
    return ''
  }
}

/**
 * The record this store link already has on the device. Besides the source id it recognizes the store's own file
 * name and, after a download, the JAR's SHA-256: a game imported from a file before has no source id, but it is still
 * the same game and must play instead of turning into an "already installed" error.
 */
async function findLocalJar(id, name = '', blob = null) {
  const records = await localJarList()
  const list = records || []
  const bySource = list.find((record) => String(record.sourceId) === String(id))
  if (bySource) return bySource
  if (name) {
    // Only an import has no source id. A store game with the same display name but another id is a different entry.
    const file = localJarName(name, id)
    const byFile = list.find((record) => record.file === file && record.sourceId == null)
    if (byFile) return byFile
  }
  if (blob) {
    const sha256 = await sha256Hex(blob)
    if (sha256) {
      const bySha = list.find((record) => record.sha256 === sha256)
      return bySha || null
    }
    // Storage without Web Crypto: a unique manifest name of an import is still enough to recover the installed copy.
    const named = name ? list.filter((record) => record.name === name && record.sourceId == null) : []
    if (named.length === 1) return named[0]
  }
  return null
}

async function findLocalFlash(dedupeKey) {
  const { records } = await listLocalFlash()
  return records.find((record) => record.dedupeKey === dedupeKey) || null
}

function installedJar(game, record) {
  return {
    ...game,
    local: true,
    file: record.file,
    name: record.name || game.name || record.file,
    localFiles: undefined,
  }
}

function installedFlash(game, record, name) {
  return {
    ...game,
    local: true,
    file: record.id,
    name: record.name || name || game.name,
    sourceUrl: record.sourceUrl || game.sourceUrl,
    dedupeKey: record.dedupeKey,
  }
}

/** A 52java JAR: reuse the installed record, otherwise download through the page queue and install it. */
async function ensureStoreJar(game, phase) {
  const id = String(game.sourceId || '')
  if (!J2ME_STORE_ID.test(id)) throw directError('direct_link_invalid', '游戏来源编号无效')
  const name = game.name || localJarName('', id)
  const installed = await findLocalJar(id, name)
  if (installed) return installedJar(game, installed)

  const path = '/__52java/download?id=' + encodeURIComponent(id)
  const jobId = `store:j2me:${id}`
  let blob
  if (onlineMode() === 'host') {
    phase({ label: '正在下载游戏…' })
    blob = await withIdleWatch(async (watch) => {
      const response = await onlineFetch(path, watch.signal)
      if (response.ok) return readBlob(response, watch)
      const body = await response.json().catch(() => null)
      throw directError('download_failed', body?.error === 'game_not_found' ? '游戏已下架' : `游戏下载失败（HTTP ${response.status}）`)
    }, HOST_DOWNLOAD_MS)
  } else {
    phase({ label: '正在下载游戏…', jobId })
    blob = await downloads().fetchBlob({
      id: jobId,
      url: onlineSourceUrl(path),
      label: name,
      kind: 'j2me',
      installer: { type: 'j2me', id, name, iconUrl: game.iconUrl || '' },
    })
  }
  if (!blob?.size) throw directError('download_failed', '下载内容为空')
  phase({ label: '正在安装游戏…' })
  let record
  try {
    record = await installJar({ id, name, iconUrl: game.iconUrl, blob })
  } catch (error) {
    if (error?.code !== 'already_installed' && error?.code !== 'already_exists') throw error
    record = await findLocalJar(id, name, blob)
    if (!record) throw error
  }
  if (onlineMode() !== 'host') await downloads().ack(jobId).catch(() => {})
  notifyLocalChange()
  return installedJar(game, record)
}

/** The catalogue card carries the store cover; the detail response often has none. */
async function flashStoreCover(code, name) {
  try {
    const query = new URLSearchParams({ query: String(name || code || '').slice(0, 120), page: '1' })
    const response = await onlineFetch('/__flash/catalog?' + query.toString())
    if (!response.ok) return ''
    const body = await response.json()
    const match = (body?.games || []).find((item) => item?.code === code && typeof item.coverUrl === 'string')
    return match?.coverUrl || ''
  } catch (_) {
    return ''
  }
}

async function ensureFlashArtwork(record, coverUrl) {
  if (validArtwork(record.artwork) || !record.id) return record
  const cover = await fetchArtwork(coverUrl).catch(() => undefined)
  if (!validArtwork(cover)) return record
  try {
    await fillArtwork(record.id, cover)
    return { ...record, artwork: cover }
  } catch (_) {
    return record
  }
}

/** A Flash store game: the stable download address is its dedupe key, so an installed copy is recognized first. */
async function ensureFlashStore(game, phase) {
  const code = String(game.storeCode || flashStoreCode(game.sourceUrl)).toUpperCase()
  if (!FLASH_STORE_CODE.test(code)) throw directError('direct_link_invalid', '游戏编号无效')
  const suffix = '/__flash/download/' + encodeURIComponent(code)
  const downloadUrl = onlineSourceUrl(suffix)
  const dedupeKey = `url:${downloadUrl}`
  // The page already ships some store games. A local copy wins either way: the library hides the bundled card while
  // it exists, so this link must play that copy or its key scheme and save area would diverge from the library's.
  const bundled = bundledFlashForStoreCode(code)
  let installed = null
  if (bundled) {
    try {
      installed = (await listLocalFlash()).records.find((record) => record.dedupeKey === dedupeKey || matchesBundledFlash(bundled, record))
    } catch (_) {
      // Storage is unavailable: the bundled file needs none, so the link still opens the game below.
      installed = null
    }
  } else {
    installed = await findLocalFlash(dedupeKey)
  }
  const catalogCover = String(game.iconUrl || game.coverUrl || '')
  if (installed) {
    const cover = installed.coverUrl || catalogCover || await flashStoreCover(code, game.name || installed.name)
    const healed = await ensureFlashArtwork(installed, cover)
    if (healed !== installed) notifyLocalChange()
    return installedFlash(game, healed)
  }
  if (bundled) {
    phase({ label: `正在打开内置游戏「${bundled.name}」…` })
    return { ...game, kind: 'flash', file: bundled.file, name: bundled.name, local: false, sourceUrl: '', dedupeKey: '' }
  }

  let detail = { name: game.name || code, coverUrl: catalogCover }
  try {
    const response = await onlineFetch('/__flash/detail/' + encodeURIComponent(code))
    if (response.ok) {
      const body = await response.json()
      if (body?.game?.name) detail = { ...detail, ...body.game }
      if (!detail.coverUrl) detail.coverUrl = catalogCover
    }
  } catch (_) {}
  const cover = detail.coverUrl || catalogCover || await flashStoreCover(code, detail.name || game.name)
  detail.coverUrl = cover
  const jobId = `store:flash:${code}`
  const host = onlineMode() === 'host'
  phase(host ? { label: '正在下载游戏…' } : { label: '正在下载游戏…', jobId })
  const fetchBlob = host
    ? () => withIdleWatch(async (watch) => {
      const response = await onlineFetch(suffix, watch.signal)
      if (!response.ok) throw directError('download_failed', `游戏下载失败（HTTP ${response.status}）`)
      return readBlob(response, watch)
    }, HOST_DOWNLOAD_MS)
    : () => downloads().fetchBlob({
      id: jobId,
      url: downloadUrl,
      label: detail.name,
      kind: 'flash',
      installer: { type: 'flash', name: detail.name, sourceUrl: downloadUrl, coverUrl: detail.coverUrl },
    })
  let record
  try {
    record = await addFromUrl(downloadUrl, { name: detail.name, artwork: await fetchArtwork(cover).catch(() => undefined), coverUrl: cover }, fetchBlob)
  } catch (error) {
    if (error?.code !== 'already_exists') throw error
    record = await findLocalFlash(dedupeKey)
    if (!record) throw error
    const healed = await ensureFlashArtwork(record, cover)
    if (healed !== record) record = healed
  }
  if (!host) await downloads().ack(jobId).catch(() => {})
  notifyLocalChange()
  return installedFlash(game, record, detail.name)
}

/** A SWF the link names by address. `addFromUrl` keeps the address as the dedupe key and validates the bytes. */
async function ensureDirectSwf(game, phase) {
  const raw = String(game.sourceUrl || '')
  if (!/^https?:\/\//i.test(raw)) throw directError('direct_link_invalid', '游戏地址无效')
  let sourceUrl
  try { sourceUrl = normalizedSwfUrl(raw) } catch (_) { throw directError('direct_link_invalid', '游戏地址无效') }
  const dedupeKey = `url:${sourceUrl}`
  const installed = await findLocalFlash(dedupeKey)
  if (installed) return installedFlash(game, installed)

  const name = game.name || 'Flash 游戏'
  const jobId = `store:swf:${sourceUrl}`
  phase({ label: '正在下载游戏…', jobId })
  let record
  try {
    record = await addFromUrl(sourceUrl, { name }, () => downloads().fetchBlob({
      id: jobId,
      url: sourceUrl,
      label: name,
      kind: 'flash',
      installer: { type: 'flash', name, sourceUrl },
    }))
  } catch (error) {
    if (error?.code !== 'already_exists') throw error
    record = await findLocalFlash(dedupeKey)
    if (!record) throw error
  }
  await downloads().ack(jobId).catch(() => {})
  notifyLocalChange()
  return installedFlash(game, record, name)
}

/** A local record named by the link: play it when it is still here, otherwise explain that the link cannot restore it. */
async function ensureLocalGame(game) {
  if (game.kind === 'j2me') {
    const records = await localJarList()
    const record = (records || []).find((entry) =>
      entry.file === game.file || (game.sourceId && String(entry.sourceId) === String(game.sourceId)))
    if (!record) throw directError('direct_link_missing')
    return installedJar(game, record)
  }
  if (game.kind === 'flash') {
    const { records } = await listLocalFlash()
    const record = records.find((entry) => entry.id === game.file || (game.sourceUrl && entry.sourceUrl === game.sourceUrl))
    if (!record) throw directError('direct_link_missing')
    return installedFlash(game, record)
  }
  if (game.kind === 'libretro' && game.local) {
    try {
      const record = await getLocalRom(game.file)
      return { ...game, ...gameFromRecord(record), name: record.name || game.name }
    } catch (_) {
      throw directError('direct_link_missing')
    }
  }
  return game
}

/**
 * Resolves a direct play route. `phase({ label, jobId? })` describes what is happening so the gate can show progress.
 * Returns the game object to play; installed games point at their local record.
 */
export async function ensureDirectGame(game, { phase = () => {} } = {}) {
  const notify = (value) => { try { phase(value) } catch (_) {} }
  switch (directSource(game)) {
    case 'jar':
    case 'mrp':
      return game
    case 'bundled': {
      // A link to the shipped game must still play the library's local copy when one exists, or the link and the
      // library would use different save areas and key schemes. No record (or no storage) plays the shipped file.
      try {
        const local = localCopyOfBundled(game, (await listLocalFlash()).records)
        if (local) return installedFlash(game, local)
      } catch (_) {}
      return game
    }
    case 'store':
      return ensureStoreJar(game, notify)
    case 'flash':
      return ensureFlashStore(game, notify)
    case 'swf':
      return ensureDirectSwf(game, notify)
    case 'local':
      return ensureLocalGame(game)
    case 'html5':
    case 'libretro':
      // A browser platform the library already ships: a copied address only needs the route fields.
      return game
    default:
      throw directError('direct_link_invalid', '这个链接不完整，无法确认游戏。')
  }
}
