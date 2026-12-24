import test from 'node:test'
import assert from 'node:assert/strict'
import { BACKUP_FORMAT, exportGames, importGames } from './local-backup.js'

const jar = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'application/java-archive' })

test('a Java backup carries the installed games and restores them', async () => {
  const added = []
  const jars = {
    list: async () => [{ file: 'game.jar', name: '游戏', vendor: '厂商', version: '1.0', data: jar, icon: null }],
    add: async (file) => { added.push({ name: file.name, size: file.size }) },
  }
  const text = await exportGames('j2me', { localJars: jars })
  const backup = JSON.parse(text)
  assert.equal(backup.format, BACKUP_FORMAT)
  assert.equal(backup.kind, 'j2me')
  assert.equal(backup.games.length, 1)
  assert.equal(backup.games[0].file, 'game.jar')
  const result = await importGames('j2me', text, { localJars: jars })
  assert.deepEqual(result, { added: 1, duplicates: 0, failed: [], total: 1 })
  assert.deepEqual(added, [{ name: 'game.jar', size: 4 }])
})

test('a Flash backup preserves the source key and counts an installed game as duplicate', async () => {
  const added = []
  const flash = {
    list: async () => ({
      records: [{ id: 'abc', name: 'Flash 游戏', description: '说明', source: 'remote', sourceUrl: 'https://example.test/a.swf', dedupeKey: 'url:https://example.test/a.swf', data: new Blob([new Uint8Array([5, 6])]) }],
    }),
  }
  const text = await exportGames('flash', { listFlash: flash.list })
  const result = await importGames('flash', text, {
    addFlashGame: async (record) => {
      if (added.length) throw Object.assign(new Error('该游戏已安装过'), { code: 'already_exists' })
      added.push(record)
    },
  })
  assert.equal(result.added, 1)
  assert.equal(result.duplicates, 0)
  assert.equal(added[0].dedupeKey, 'url:https://example.test/a.swf')
  assert.equal(added[0].source, 'remote')
  assert.equal(result.total, 1)
})

test('another kind or a malformed file is refused', async () => {
  await assert.rejects(() => importGames('flash', 'not json'), /不是小潮霸王的游戏备份/)
  const javaBackup = JSON.stringify({ format: BACKUP_FORMAT, version: 1, kind: 'j2me', games: [] })
  await assert.rejects(() => importGames('flash', javaBackup), /不属于当前分类/)
})

test('one bad game does not stop the others and is reported', async () => {
  const text = JSON.stringify({
    format: BACKUP_FORMAT, version: 1, kind: 'j2me', games: [
      { file: 'a.jar', name: 'A', data: '' },
      { file: 'b.jar', name: 'B', data: btoa(String.fromCharCode(7)) },
    ],
  })
  const added = []
  const result = await importGames('j2me', text, { localJars: { add: async (file) => { added.push(file.name) } } })
  assert.equal(result.added, 1)
  assert.equal(result.failed.length, 1)
  assert.deepEqual(added, ['b.jar'])
})

test('a console ROM backup carries the ROM file and restores it through the local ROM store', async () => {
  const rom = new Blob([new Uint8Array([0x4e, 0x45, 0x53, 0x1a, 1, 2])])
  const added = []
  const text = await exportGames('libretro', {
    listRoms: async () => ({
      records: [{
        id: 'rom-1', filename: 'demo.nes', name: '演示卡带', developer: '作者', description: '说明', license: 'MIT',
        source: 'homebrew', sourceUrl: 'https://example.test/demo.nes', slug: 'demo', storeFile: 'demo.nes',
        coverUrl: 'https://example.test/demo.png', dedupeKey: 'homebrew:demo:demo.nes', sha256: 'abc', system: 'nes', data: rom,
      }],
    }),
  })
  const backup = JSON.parse(text)
  assert.equal(backup.kind, 'libretro')
  assert.equal(backup.games[0].filename, 'demo.nes')
  const result = await importGames('libretro', text, {
    addRomGame: async (record) => {
      added.push({ filename: record.filename, name: record.name, source: record.source, dedupeKey: record.dedupeKey, size: record.blob.size })
    },
  })
  assert.deepEqual(result, { added: 1, duplicates: 0, failed: [], total: 1 })
  assert.deepEqual(added, [{ filename: 'demo.nes', name: '演示卡带', source: 'homebrew', dedupeKey: 'homebrew:demo:demo.nes', size: 6 }])
})


test('a null or non-object backup entry fails alone and later games still restore', async () => {
  const text = JSON.stringify({
    format: BACKUP_FORMAT, version: 1, kind: 'flash', games: [
      null,
      { file: 'a.swf', name: 'A', data: btoa(String.fromCharCode(1, 2)), source: 'file', dedupeKey: 'backup:a' },
    ],
  })
  const added = []
  const result = await importGames('flash', text, { addFlashGame: async (record) => { added.push(record.name) } })
  assert.equal(result.added, 1)
  assert.equal(result.duplicates, 0)
  assert.equal(result.failed.length, 1)
  assert.match(result.failed[0], /^\?：游戏数据已损坏$/)
  assert.deepEqual(added, ['A'])
})

test('a console backup can be limited to the system whose tab exported it', async () => {
  const records = [
    { id: 'n1', filename: 'a.nes', name: 'NES', source: 'file', dedupeKey: 'k1', system: 'nes', data: new Blob([new Uint8Array([1])]) },
    { id: 'g1', filename: 'b.gb', name: 'GB', source: 'file', dedupeKey: 'k2', system: 'gb', data: new Blob([new Uint8Array([2])]) },
  ]
  const listRoms = async () => ({ records })
  const nesBackup = JSON.parse(await exportGames('libretro', { listRoms, system: 'nes' }))
  assert.deepEqual(nesBackup.games.map((game) => game.filename), ['a.nes'])
  const allBackup = JSON.parse(await exportGames('libretro', { listRoms }))
  assert.deepEqual(allBackup.games.map((game) => game.filename), ['a.nes', 'b.gb'])
})


test('an export that would exceed the import limit is refused before encoding the games', async () => {
  const big = new Blob([new Uint8Array(64)])
  await assert.rejects(
    () => exportGames('libretro', {
      listRoms: async () => ({ records: [{ id: 'r1', filename: 'a.nes', name: 'A', system: 'nes', dedupeKey: 'k', data: big }] }),
      maxBytes: 80,
    }),
    /备份文件过大.*分批备份/,
  )
  const text = await exportGames('libretro', {
    listRoms: async () => ({ records: [{ id: 'r1', filename: 'a.nes', name: 'A', system: 'nes', dedupeKey: 'k', data: big }] }),
    maxBytes: 8192,
  })
  assert.ok(text.length <= 8192)
})

test('a developer error while restoring one backup entry becomes a Chinese failure and does not expose raw text', async () => {
  const text = JSON.stringify({
    format: BACKUP_FORMAT, version: 1, kind: 'flash',
    games: [{ file: 'bad.swf', name: 'Bad', data: btoa(String.fromCharCode(1)), source: 'file', dedupeKey: 'backup:bad' }],
  })
  const result = await importGames('flash', text, {
    addFlashGame: async () => { throw new Error('not a zip') },
  })
  assert.equal(result.added, 0)
  assert.equal(result.failed.length, 1)
  assert.match(result.failed[0], /^Bad：导入失败$/)
  assert.doesNotMatch(result.failed[0], /not a zip/)
})
