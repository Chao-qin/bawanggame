// Opening a shared link on a device that does not have the game yet. A link carries its source (the 52java store, a
// Flash store code, or a SWF address); this module downloads and installs the game through the same queue and
// installers the stores use, then hands back the local game to play. Links without a source are never downloaded:
// the caller shows a clear message instead of a runtime failure.
import { fetchArtwork } from './artwork.js'
import { downloads } from './downloads.js'
import { installJar } from './game-install.js'
import { readBlob, withIdleWatch } from './idle.js'
import { localJarName } from './lobby-data.js'
import { addFromUrl, list as listLocalFlash, normalizedSwfUrl } from './localFlash.js'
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

async function findLocalJar(id) {
  const records = await localJarList()
  return (records || []).find((record) => String(record.sourceId) === String(id)) || null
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
  const installed = await findLocalJar(id)
  if (installed) return installedJar(game, installed)

  const path = '/__52java/download?id=' + encodeURIComponent(id)
  const name = game.name || localJarName('', id)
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
    record = await findLocalJar(id)
    if (!record) throw error
  }
  if (onlineMode() !== 'host') await downloads().ack(jobId).catch(() => {})
  return installedJar(game, record)
}

/** A Flash store game: the stable download address is its dedupe key, so an installed copy is recognized first. */
async function ensureFlashStore(game, phase) {
  const code = String(game.storeCode || flashStoreCode(game.sourceUrl)).toUpperCase()
  if (!FLASH_STORE_CODE.test(code)) throw directError('direct_link_invalid', '游戏编号无效')
  const suffix = '/__flash/download/' + encodeURIComponent(code)
  const downloadUrl = onlineSourceUrl(suffix)
  const dedupeKey = `url:${downloadUrl}`
  const installed = await findLocalFlash(dedupeKey)
  if (installed) return installedFlash(game, installed)

  let detail = { name: game.name || code, coverUrl: '' }
  try {
    const response = await onlineFetch('/__flash/detail/' + encodeURIComponent(code))
    if (response.ok) {
      const body = await response.json()
      if (body?.game?.name) detail = { ...detail, ...body.game }
    }
  } catch (_) {}
  phase({ label: '正在下载游戏…' })
  const jobId = `store:flash:${code}`
  const host = onlineMode() === 'host'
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
    record = await addFromUrl(downloadUrl, { name: detail.name, artwork: await fetchArtwork(detail.coverUrl).catch(() => undefined) }, fetchBlob)
  } catch (error) {
    if (error?.code !== 'already_exists') throw error
    record = await findLocalFlash(dedupeKey)
    if (!record) throw error
  }
  if (!host) await downloads().ack(jobId).catch(() => {})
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
  phase({ label: '正在下载游戏…' })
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
    case 'bundled':
      return game
    case 'store':
      return ensureStoreJar(game, notify)
    case 'flash':
      return ensureFlashStore(game, notify)
    case 'swf':
      return ensureDirectSwf(game, notify)
    case 'local':
      return ensureLocalGame(game)
    default:
      throw directError('direct_link_invalid', '这个链接不完整，无法确认游戏。')
  }
}
