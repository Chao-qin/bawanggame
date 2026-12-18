import assert from 'node:assert/strict'
import test from 'node:test'
import {
  base64ToText,
  bytesToBase64,
  createSavePackage,
  LEGACY_J2ME_FORMAT,
  parseSavePackage,
  SAVE_PACKAGE_FORMAT,
  SAVE_PACKAGE_VERSION,
  savePackageFileName,
  textToBase64,
} from './save-package.js'

const slot = {
  platform: 'j2me',
  gameKey: 'game-1',
  gameName: '仙剑奇侠传',
  slot: '苏州城',
  kind: 'manual',
  at: 1_700_000_000_000,
  format: 'xiaochao-j2me-saves',
  formatVersion: 1,
  files: [
    { path: '@rms/save', data: bytesToBase64(new Uint8Array([0, 1, 2, 255])) },
    { path: '/card/save.dat', data: textToBase64('进度'), encoding: 'utf8' },
  ],
}

test('builds a v2 package with one slot holding several files', async () => {
  const pkg = await createSavePackage({ slots: [slot], profile: { name: '小侠' }, settings: { glass: 'on' } })
  assert.equal(pkg.format, SAVE_PACKAGE_FORMAT)
  assert.equal(pkg.formatVersion, SAVE_PACKAGE_VERSION)
  assert.equal(pkg.slots.length, 1)
  assert.equal(pkg.slots[0].files.length, 2)
  assert.match(pkg.slots[0].files[0].checksum, /^(sha256|fnv1a):/)
  assert.equal(pkg.slots[0].files[1].encoding, 'utf8')
  assert.ok(pkg.slots[0].bytes > 0)
  assert.deepEqual(pkg.profile, { name: '小侠' })
})

test('parses its own package and preserves the file bytes', async () => {
  const pkg = await createSavePackage({ slots: [slot] })
  const parsed = await parseSavePackage(JSON.stringify(pkg))
  assert.equal(parsed.slots[0].slot, '苏州城')
  assert.equal(parsed.slots[0].files[0].data, slot.files[0].data)
  assert.equal(base64ToText(parsed.slots[0].files[1].data), '进度')
})

test('rejects a package whose file bytes were changed', async () => {
  const pkg = await createSavePackage({ slots: [slot] })
  pkg.slots[0].files[0].data = bytesToBase64(new Uint8Array([9, 9, 9]))
  await assert.rejects(parseSavePackage(pkg), /校验失败/)
})

test('a package without checksums is not accepted', async () => {
  const pkg = await createSavePackage({ slots: [slot] })
  delete pkg.slots[0].files[0].checksum
  await assert.rejects(parseSavePackage(pkg), /缺少校验和/)
})

test('a newer format version is refused instead of silently misread', async () => {
  const pkg = await createSavePackage({ slots: [slot] })
  pkg.formatVersion = SAVE_PACKAGE_VERSION + 1
  await assert.rejects(parseSavePackage(pkg), /版本过高/)
})

test('legacy J2ME single-slot export imports as a v2 package', async () => {
  const legacy = {
    format: LEGACY_J2ME_FORMAT,
    version: 1,
    game: 'game-1',
    name: '旧存档',
    at: 1_600_000_000_000,
    files: [{ path: '@rms/save', data: bytesToBase64(new Uint8Array([7, 8, 9])) }],
  }
  const parsed = await parseSavePackage(JSON.stringify(legacy))
  assert.equal(parsed.formatVersion, SAVE_PACKAGE_VERSION)
  assert.equal(parsed.slots[0].platform, 'j2me')
  assert.equal(parsed.slots[0].slot, '旧存档')
  assert.equal(parsed.slots[0].files[0].path, '@rms/save')
  assert.match(parsed.slots[0].files[0].checksum, /^(sha256|fnv1a):/)
})

test('an unknown format and empty slots are refused', async () => {
  await assert.rejects(parseSavePackage(JSON.stringify({ format: 'other' })), /不是小潮霸王的存档包/)
  await assert.rejects(createSavePackage({ slots: [] }), /至少需要一个槽位/)
})

test('the package filename is stable and sortable', () => {
  assert.equal(savePackageFileName(new Date(2026, 11, 15, 9, 5).getTime()), 'xiaochao-saves-20261215-0905.json')
})
test('accepts an HTML5 save slot in the same package', async () => {
  const html5 = { ...slot, platform: 'html5', gameKey: 'demo/index.html', gameName: '像素计数器', format: 'xiaochao-html5-saves', files: [{ path: 'save.json', data: textToBase64('{"count":3}'), encoding: 'utf8' }] }
  const pkg = await createSavePackage({ slots: [html5] })
  assert.equal(pkg.slots[0].platform, 'html5')
  assert.equal(pkg.slots[0].gameKey, 'demo/index.html')
})
