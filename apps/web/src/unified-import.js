// One import path for the whole library: files are recognised by extension and sent to the local store that
// owns them (Java JAR, Flash SWF, console ROM) and library backups are restored for their own kind.
import { MAX_BACKUP_JSON_BYTES, parseGamesBackup, restoreGamesBackup } from './local-backup.js'
import { explain } from './readable.js'
import { addFromFile as addFlashFile } from './localFlash.js'
import { addFromFile as addRomFile } from './localRoms.js'

export const UNIFIED_IMPORT_ACCEPT = '.jar,.swf,.nes,.gb,.gbc,.gba,.json,application/java-archive,application/x-shockwave-flash,application/json'
const ROM_EXTENSIONS = new Set(['nes', 'gb', 'gbc', 'gba'])
const BACKUP_KINDS = new Set(['j2me', 'flash', 'libretro'])
export const IMPORT_KIND_LABEL = Object.freeze({ j2me: 'Java', flash: 'Flash', libretro: '经典主机' })
const UNSUPPORTED = '不支持的文件类型（支持 .jar、.swf、.nes、.gb、.gbc、.gba 和 .json 备份）'

export function fileExtension(filename) {
  const match = /\.([A-Za-z0-9]+)$/.exec(String(filename || '').trim())
  return match ? match[1].toLowerCase() : ''
}

/** What a picked file is: one of the local game kinds, a library backup, or null when unsupported. */
export function importKindForFile(filename) {
  const extension = fileExtension(filename)
  if (extension === 'jar') return 'j2me'
  if (extension === 'swf') return 'flash'
  if (ROM_EXTENSIONS.has(extension)) return 'libretro'
  if (extension === 'json') return 'backup'
  return null
}

function isDuplicate(error) {
  return error?.code === 'already_installed' || error?.code === 'already_exists' || /已安装过/.test(String(error?.message || ''))
}

const defaultDeps = {
  addJar: (file) => {
    if (typeof window === 'undefined' || !window.LocalJars?.add) throw new Error('本机存储不可用，请重新打开后重试')
    return window.LocalJars.add(file)
  },
  addFlash: (file) => addFlashFile(file, { name: file.name.replace(/\.swf$/i, '') }),
  addRom: (file) => addRomFile(file),
  importBackup: (kind, backup) => restoreGamesBackup(kind, backup),
}

const reasonOf = (error, fallback) => {
  try { return explain(error, fallback, 'import') } catch { return fallback }
}

/** Import any mix of game files and backups picked together; each file succeeds or fails on its own. */
export async function importGameFiles(files, deps = {}) {
  const { addJar, addFlash, addRom, importBackup } = { ...defaultDeps, ...deps }
  const list = Array.from(files || [])
  const report = { total: list.length, added: 0, duplicates: 0, failed: [], byKind: {} }
  const bucket = (kind) => {
    if (!report.byKind[kind]) report.byKind[kind] = { added: 0, duplicates: 0, failed: 0 }
    return report.byKind[kind]
  }
  const recordFailure = (name, kind, reason) => {
    report.failed.push({ name, reason })
    if (kind) bucket(kind).failed += 1
  }
  const recordSuccess = (kind) => {
    report.added += 1
    bucket(kind).added += 1
  }
  const recordDuplicate = (kind) => {
    report.duplicates += 1
    bucket(kind).duplicates += 1
  }

  for (const file of list) {
    const name = String(file?.name || '')
    const kind = importKindForFile(name)
    if (!kind) {
      recordFailure(name || '文件', null, UNSUPPORTED)
      continue
    }
    if (kind === 'backup') {
      let backup
      try {
        if (Number(file?.size) > MAX_BACKUP_JSON_BYTES) throw new Error('备份文件过大')
        backup = parseGamesBackup(await file.text())
        if (!BACKUP_KINDS.has(backup.kind)) throw new Error('不是小潮霸王的游戏备份，或版本不受支持')
        const result = await importBackup(backup.kind, backup)
        report.added += Number(result.added) || 0
        report.duplicates += Number(result.duplicates) || 0
        const kindCounts = bucket(backup.kind)
        kindCounts.added += Number(result.added) || 0
        kindCounts.duplicates += Number(result.duplicates) || 0
        for (const failure of result.failed || []) {
          recordFailure(name, backup.kind, `备份中的游戏无法恢复：${failure}`)
        }
      } catch (error) {
        recordFailure(name, backup?.kind || null, reasonOf(error, '备份恢复失败，文件可能已损坏'))
      }
      continue
    }
    try {
      if (kind === 'j2me') await addJar(file)
      else if (kind === 'flash') await addFlash(file)
      else await addRom(file)
      recordSuccess(kind)
    } catch (error) {
      if (isDuplicate(error)) recordDuplicate(kind)
      else recordFailure(name, kind, reasonOf(error, '文件损坏，或本机存储不可用'))
    }
  }
  return report
}

/** The notice text for an import report; names the kinds that received games and lists the first failures. */
export function formatImportReport(report) {
  if (!report) return ''
  const counts = Object.entries(report.byKind || {})
    .filter(([, value]) => value.added > 0)
    .map(([kind, value]) => `${IMPORT_KIND_LABEL[kind] || kind} ${value.added}`)
  const failureText = (report.failed || []).slice(0, 3).map((item) => `${item.name}：${item.reason}`).join('；')
  const parts = []
  if (report.added) parts.push(`已导入 ${report.added} 款${counts.length ? `（${counts.join('、')}）` : ''}`)
  if (report.duplicates) parts.push(`${report.duplicates} 款已安装过`)
  if (report.failed?.length) parts.push(`${report.failed.length} 个失败（${failureText}）`)
  if (!parts.length) return '没有可导入的文件'
  if (!report.added && !report.duplicates) return `导入失败：${failureText || '没有可导入的文件'}`
  return parts.join('，')
}
