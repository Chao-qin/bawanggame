import assert from 'node:assert/strict'
import test from 'node:test'
import { BACKUP_FORMAT, MAX_BACKUP_JSON_BYTES } from './local-backup.js'
import { fileExtension, formatImportReport, importGameFiles, importKindForFile, UNIFIED_IMPORT_ACCEPT } from './unified-import.js'

const file = (name) => ({ name })

test('the unified picker recognises every local game type and backups', () => {
  assert.deepEqual(UNIFIED_IMPORT_ACCEPT.split(',')[0], '.jar')
  for (const accepted of ['.jar', '.swf', '.nes', '.gb', '.gbc', '.gba', '.json']) assert.ok(UNIFIED_IMPORT_ACCEPT.includes(accepted))
  assert.equal(fileExtension('GAME.SWF'), 'swf')
  assert.equal(importKindForFile('game.jar'), 'j2me')
  assert.equal(importKindForFile('game.swf'), 'flash')
  for (const ext of ['nes', 'gb', 'gbc', 'gba']) assert.equal(importKindForFile(`game.${ext}`), 'libretro')
  assert.equal(importKindForFile('backup.json'), 'backup')
  assert.equal(importKindForFile('game.zip'), null)
})

test('a mixed pick imports each game into its own store and reports per-kind totals', async () => {
  const added = { jar: [], flash: [], rom: [], backup: [] }
  const report = await importGameFiles([
    file('a.jar'), file('b.swf'), file('c.nes'), file('d.gba'), file('e.txt'),
  ], {
    addJar: async (item) => { added.jar.push(item.name) },
    addFlash: async (item) => { added.flash.push(item.name) },
    addRom: async (item) => { added.rom.push(item.name) },
    importBackup: async (kind, text) => { added.backup.push([kind, text]) },
  })
  assert.deepEqual(added.jar, ['a.jar'])
  assert.deepEqual(added.flash, ['b.swf'])
  assert.deepEqual(added.rom, ['c.nes', 'd.gba'])
  assert.deepEqual(report, {
    total: 5, added: 4, duplicates: 0,
    failed: [{ name: 'e.txt', reason: '不支持的文件类型（支持 .jar、.swf、.nes、.gb、.gbc、.gba 和 .json 备份）' }],
    byKind: {
      j2me: { added: 1, duplicates: 0, failed: 0 },
      flash: { added: 1, duplicates: 0, failed: 0 },
      libretro: { added: 2, duplicates: 0, failed: 0 },
    },
  })
  assert.equal(formatImportReport(report), '已导入 4 款（Java 1、Flash 1、经典主机 2），1 个失败（e.txt：不支持的文件类型（支持 .jar、.swf、.nes、.gb、.gbc、.gba 和 .json 备份））')
})

test('duplicates and invalid files do not stop the other files in the pick', async () => {
  const report = await importGameFiles([file('dup.jar'), file('bad.swf'), file('ok.gb')], {
    addJar: async () => { throw Object.assign(new Error('该游戏已安装过'), { code: 'already_installed' }) },
    addFlash: async () => { throw Object.assign(new Error('文件不是有效的 SWF'), { code: 'invalid_swf' }) },
    addRom: async () => {},
  })
  assert.equal(report.added, 1)
  assert.equal(report.duplicates, 1)
  assert.equal(report.failed.length, 1)
  assert.equal(formatImportReport(report), '已导入 1 款（经典主机 1），1 款已安装过，1 个失败（bad.swf：文件不是有效的 SWF）')
  assert.equal(formatImportReport({ byKind: {}, added: 0, duplicates: 0, failed: [] }), '没有可导入的文件')
  assert.equal(formatImportReport({ byKind: {}, added: 0, duplicates: 0, failed: [{ name: 'x.zip', reason: '不支持' }] }), '导入失败：x.zip：不支持')
})

test('a JSON backup is restored for the kind it names, even from another tab', async () => {
  const calls = []
  const text = JSON.stringify({ format: BACKUP_FORMAT, version: 1, kind: 'libretro', games: [{ filename: 'a.nes' }] })
  const backup = { name: 'games.json', text: async () => text }
  const report = await importGameFiles([backup], {
    importBackup: async (kind, parsed) => { calls.push([kind, parsed.kind === 'libretro' && parsed.games.length === 1]); return { added: 1, duplicates: 0, failed: [], total: 1 } },
  })
  assert.deepEqual(calls, [['libretro', true]])
  assert.equal(report.added, 1)
  assert.equal(report.byKind.libretro.added, 1)
  assert.equal(formatImportReport(report), '已导入 1 款（经典主机 1）')
})

test('a malformed or foreign backup is refused without hiding other files', async () => {
  const report = await importGameFiles([
    { name: 'wrong.json', text: async () => '{"format":"other"}' },
    { name: 'bad.json', text: async () => 'not json' },
    file('ok.swf'),
  ], { addFlash: async () => {} })
  assert.equal(report.added, 1)
  assert.equal(report.failed.length, 2)
  assert.ok(report.failed.every((item) => /备份/.test(item.reason)))
})

test('a backup with some bad entries counts them as failures', async () => {
  const text = JSON.stringify({ format: BACKUP_FORMAT, version: 1, kind: 'flash', games: [{ file: 'a.swf', data: '' }] })
  const report = await importGameFiles([{ name: 'flash.json', text: async () => text }], {
    importBackup: async () => ({ added: 1, duplicates: 0, failed: ['坏游戏：损坏'], total: 2 }),
  })
  assert.equal(report.added, 1)
  assert.equal(report.byKind.flash.failed, 1)
  assert.equal(report.failed.length, 1)
})


test('a backup larger than the limit is rejected before it is read or parsed', async () => {
  let read = false
  const report = await importGameFiles([{
    name: 'huge.json', size: MAX_BACKUP_JSON_BYTES + 1,
    text: async () => { read = true; return '{}' },
  }])
  assert.equal(read, false)
  assert.equal(report.failed.length, 1)
  assert.equal(report.failed[0].reason, '备份文件过大')
  assert.equal(formatImportReport(report), '导入失败：huge.json：备份文件过大')
  const oversizedText = await importGameFiles([{ name: 'huge.json', text: async () => ' '.repeat(MAX_BACKUP_JSON_BYTES + 1) }])
  assert.equal(oversizedText.failed[0].reason, '备份文件过大')
})

test('reader-facing errors keep Chinese messages and replace developer errors with the import fallback', async () => {
  const report = await importGameFiles([file('broken.jar'), file('broken.nes')], {
    addJar: async () => { throw new Error('not a zip') },
    addRom: async () => { throw new Error('文件不是有效的 ROM') },
  })
  assert.deepEqual(report.failed, [
    { name: 'broken.jar', reason: '文件损坏，或本机存储不可用' },
    { name: 'broken.nes', reason: '文件不是有效的 ROM' },
  ])
})
