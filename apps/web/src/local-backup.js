// Backup for the games installed on this device. They live in the page's own storage, which a browser keeps across app
// updates but the operating system clears when the app is reinstalled (or the user clears site data). This file is the
// way back: one JSON holding the games themselves; the user can keep it anywhere and restore it after a reinstall.
// Save slots are not games: Java slots have their own export in the emulator and the unified 存档 page has the rest.
import { add as addFlash, list as listLocalFlash } from './localFlash.js'
import { explain } from './readable.js'
import { add as addRom, list as listLocalRoms } from './localRoms.js'

export const BACKUP_FORMAT = 'xiaochao.local-games'
export const BACKUP_VERSION = 1
export const MAX_BACKUP_JSON_BYTES = 256 * 1024 * 1024

function backupTooLarge(maxBytes) {
  return new Error(`备份文件过大（超过 ${Math.max(1, Math.round(maxBytes / 1024 / 1024))} MB），请减少本机游戏后分批备份`)
}

// Base64 expands each blob to 4/3 its size; 4096 bytes per entry covers the metadata the JSON format adds.
function assertBackupFits(records, maxBytes) {
  let total = 1024
  for (const record of records) {
    if (!record || (!record.data && record.file === undefined)) continue
    if (record.data instanceof Blob) total += 4096 + 4 * Math.ceil(record.data.size / 3)
    else total += 4096
    if (Number.isFinite(maxBytes) && total > maxBytes) throw backupTooLarge(maxBytes)
  }
  return total
}

function reasonOf(error, fallback) {
  try { return explain(error, fallback, 'restore') } catch { return fallback }
}

function bytesToBase64(bytes) {
  let binary = ''
  for (let index = 0; index < bytes.length; index += 32768) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 32768))
  }
  return btoa(binary)
}

function base64ToBytes(text) {
  const binary = atob(String(text || ''))
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

async function blobToBase64(blob) {
  if (!(blob instanceof Blob)) throw new Error('游戏数据已损坏')
  return bytesToBase64(new Uint8Array(await blob.arrayBuffer()))
}

function serializeBackup(kind, games, maxBytes) {
  const text = JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, kind, at: Date.now(), games })
  if (Number.isFinite(maxBytes) && text.length > maxBytes) throw backupTooLarge(maxBytes)
  return text
}

/** The installed games of one library tab, as the text of a backup file. */
export async function exportGames(kind, { localJars = globalThis.LocalJars, listFlash = listLocalFlash, listRoms = listLocalRoms, system = '', maxBytes = MAX_BACKUP_JSON_BYTES } = {}) {
  if (kind === 'j2me') {
    if (!localJars || typeof localJars.list !== 'function') throw new Error('本机存储不可用')
    const records = (await localJars.list()) || []
    assertBackupFits(records, maxBytes)
    const games = []
    for (const record of records || []) {
      if (!record?.file || !(record.data instanceof Blob)) continue
      games.push({
        file: record.file,
        name: record.name || record.file,
        vendor: record.vendor || '',
        version: record.version || '',
        suiteName: record.suiteName || '',
        data: await blobToBase64(record.data),
      })
    }
    return serializeBackup(kind, games, maxBytes)
  }
  if (kind === 'flash') {
    const { records } = await listFlash()
    assertBackupFits(records || [], maxBytes)
    const games = []
    for (const record of records || []) {
      games.push({
        file: record.id,
        name: record.name,
        description: record.description || '',
        source: record.source,
        sourceUrl: record.sourceUrl || '',
        dedupeKey: record.dedupeKey,
        data: await blobToBase64(record.data),
      })
    }
    return serializeBackup(kind, games, maxBytes)
  }
  if (kind === 'libretro') {
    const { records } = await listRoms()
    const scoped = (records || []).filter((record) => !system || record.system === system)
    assertBackupFits(scoped, maxBytes)
    const games = []
    for (const record of scoped) {
      if (!record?.data || !(record.data instanceof Blob)) continue
      games.push({
        file: record.id,
        filename: record.filename || '',
        name: record.name || '',
        developer: record.developer || '',
        description: record.description || '',
        license: record.license || '',
        source: record.source,
        sourceUrl: record.sourceUrl || '',
        slug: record.slug || '',
        storeFile: record.storeFile || '',
        coverUrl: record.coverUrl || '',
        dedupeKey: record.dedupeKey,
        sha256: record.sha256 || '',
        system: record.system || '',
        data: await blobToBase64(record.data),
      })
    }
    return serializeBackup(kind, games, maxBytes)
  }
  throw new Error('这个分类没有本机游戏')
}

/** Parse and size-check one backup text with a single JSON.parse; callers can preflight file.size first. */
export function parseGamesBackup(text) {
  const raw = String(text || '')
  if (raw.length > MAX_BACKUP_JSON_BYTES) throw new Error('备份文件过大')
  let backup
  try {
    backup = JSON.parse(raw)
  } catch {
    throw new Error('不是小潮霸王的游戏备份')
  }
  if (!backup || backup.format !== BACKUP_FORMAT || backup.version !== BACKUP_VERSION || !Array.isArray(backup.games)) {
    throw new Error('不是小潮霸王的游戏备份')
  }
  return backup
}

/** Install the valid entries of a parsed backup; one bad game never stops the entries after it. */
export async function restoreGamesBackup(kind, backup, { localJars = globalThis.LocalJars, addFlashGame = addFlash, addRomGame = addRom } = {}) {
  if (!backup || backup.format !== BACKUP_FORMAT || backup.version !== BACKUP_VERSION || backup.kind !== kind || !Array.isArray(backup.games)) {
    throw new Error('这个备份不属于当前分类')
  }
  let added = 0
  let duplicates = 0
  const failed = []
  for (const game of backup.games) {
    const label = String(game?.name || game?.file || '?')
    try {
      if (!game || typeof game !== 'object' || Array.isArray(game)) throw new Error('游戏数据已损坏')
      const bytes = base64ToBytes(game.data)
      if (!bytes.length) throw new Error('空文件')
      const name = String(game.name || game.file || 'game')
      if (kind === 'j2me') {
        if (!localJars || typeof localJars.add !== 'function') throw new Error('本机存储不可用')
        const file = String(game.file || name)
        const typed = file.toLowerCase().endsWith('.jar') ? file : `${file}.jar`
        await localJars.add(new File([bytes], typed, { type: 'application/java-archive' }))
      } else if (kind === 'flash') {
        await addFlashGame({
          name,
          description: game.description || '',
          source: ['file', 'remote', 'bundled'].includes(game.source) ? game.source : 'file',
          sourceUrl: game.sourceUrl || '',
          blob: new File([bytes], String(game.file || `${name}.swf`), { type: 'application/x-shockwave-flash' }),
          dedupeKey: game.dedupeKey || `backup:${game.file || name}`,
        })
      } else {
        const filename = String(game.filename || '').trim()
        if (!filename) throw new Error('ROM 备份缺少文件名')
        if (typeof addRomGame !== 'function') throw new Error('本机存储不可用')
        await addRomGame({
          name,
          filename,
          developer: game.developer || '',
          description: game.description || '',
          license: game.license || '',
          source: ['file', 'homebrew'].includes(game.source) ? game.source : 'file',
          sourceUrl: game.sourceUrl || '',
          slug: game.slug || '',
          storeFile: game.storeFile || '',
          coverUrl: game.coverUrl || '',
          blob: new File([bytes], filename.split('/').pop() || filename, { type: 'application/octet-stream' }),
          dedupeKey: game.dedupeKey || `backup:${game.file || filename}`,
          sha256: game.sha256 || undefined,
        })
      }
      added += 1
    } catch (error) {
      if (error?.code === 'already_exists' || error?.code === 'already_installed' || /已安装过/.test(error?.message || '')) duplicates += 1
      else failed.push(`${label}：${reasonOf(error, '导入失败')}`)
    }
  }
  return { added, duplicates, failed, total: backup.games.length }
}

/** Reads a backup and installs what is missing; a game already installed counts as a duplicate, not a failure. */
export async function importGames(kind, text, options = {}) {
  const backup = parseGamesBackup(text)
  if (backup.kind !== kind) throw new Error('这个备份不属于当前分类')
  return restoreGamesBackup(kind, backup, options)
}

export function backupFileName(kind, at = Date.now()) {
  const date = new Date(at)
  const two = (value) => String(value).padStart(2, '0')
  return `xiaochao-${kind}-games-${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}.json`
}

/** Saves the backup: a browser downloads it; the app writes it to Android's public Downloads (or shares it on iOS),
 *  because a WebView's own download would be dropped. Resolves to the path the app used, if it used one. */
export async function saveText(text, fileName) {
  const host = globalThis.__XIAOCHAO_RN_HOST__
  if (host && typeof host.request === 'function' && Array.isArray(host.capabilities) && host.capabilities.includes('files.share')) {
    const result = await host.request('files.share', { name: fileName, text }, 300_000)
    if (result?.error === 'cancelled') throw new Error('已取消保存')
    if (!result?.ok) throw new Error('无法保存备份文件，请检查应用的文件权限')
    return result
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return { ok: true }
}
