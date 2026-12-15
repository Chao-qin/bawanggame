import assert from 'node:assert/strict'
import test from 'node:test'
import {
  CloudBackupError, createCloudAccount, deleteCloudAccount, downloadCloudBackup, formatSyncCode,
  listCloudBackups, normalizeSyncCode, readStoredSyncCode, storeSyncCode, uploadCloudBackup,
} from './cloud-backup.js'

const CODE = 'ABCD2345EFGH6789JKMN2345'

function storage(initial = {}) {
  const values = new Map(Object.entries(initial))
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) }
}

function respond(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

test('sync codes accept dashes and fold ambiguous characters', () => {
  assert.equal(normalizeSyncCode('abcd-2345-efgh-6789-jkmn-2345'), CODE)
  assert.equal(formatSyncCode(CODE), 'ABCD-2345-EFGH-6789-JKMN-2345')
  assert.equal(normalizeSyncCode('ABCD-2345-EFGH-6789-JKMN-234O'), 'ABCD2345EFGH6789JKMN2340')
  assert.equal(normalizeSyncCode('ABCD-2345-EFGH-6789-JKMN-234I'), 'ABCD2345EFGH6789JKMN2341')
  assert.equal(normalizeSyncCode('ABCD-2345-EFGH-6789-JKMN-234L'), 'ABCD2345EFGH6789JKMN2341')
  assert.equal(normalizeSyncCode('short'), '')
})

test('the code is stored locally and can be cleared', () => {
  const value = storage()
  assert.equal(storeSyncCode('ABCD-2345-EFGH-6789-JKMN-2345', value), CODE)
  assert.equal(readStoredSyncCode(value), CODE)
  value.removeItem('xiaochao.sync.code.v1')
  assert.equal(readStoredSyncCode(value), '')
})

test('create, list and upload use the documented API shape', async () => {
  const calls = []
  const fetchImpl = async (path, options) => {
    calls.push({ path, options, body: options.body ? JSON.parse(options.body) : null })
    if (path === '/__sync' && options.method === 'POST') return respond(201, { code: CODE, formatted: formatSyncCode(CODE) })
    if (path === '/__sync') return respond(200, { backups: [{ id: 'a'.repeat(18), name: '手机' }] })
    return respond(201, { backup: { id: 'b'.repeat(18), name: '手机', slots: 1 } })
  }
  assert.deepEqual(await createCloudAccount(fetchImpl), { code: CODE, formatted: formatSyncCode(CODE) })
  assert.equal((await listCloudBackups(CODE, fetchImpl))[0].name, '手机')
  const pkg = { format: 'xiaochao-save-package', slots: [{ platform: 'libretro' }] }
  const backup = await uploadCloudBackup(CODE, pkg, { name: '手机', fetchImpl })
  assert.equal(backup.name, '手机')
  assert.deepEqual(calls[2].body, { name: '手机', slots: 1, package: pkg })
  assert.equal(calls[2].options.headers.authorization, `Bearer ${CODE}`)
})

test('download and account deletion keep the code in the authorization header', async () => {
  const seen = []
  const fetchImpl = async (path, options) => {
    seen.push([path, options.headers.authorization])
    if (path === '/__sync') return respond(200, { ok: true })
    return respond(200, { format: 'xiaochao-save-package', slots: [] })
  }
  assert.equal((await downloadCloudBackup(CODE, 'a'.repeat(18), fetchImpl)).format, 'xiaochao-save-package')
  await deleteCloudAccount(CODE, fetchImpl)
  assert.deepEqual(seen, [['/__sync/backups/' + 'a'.repeat(18), `Bearer ${CODE}`], ['/__sync', `Bearer ${CODE}`]])
})

test('HTTP failures become actionable Chinese errors', async () => {
  await assert.rejects(
    () => listCloudBackups(CODE, async () => respond(401, { error: 'invalid_code' })),
    (error) => error instanceof CloudBackupError && error.status === 401 && error.message.includes('同步码'),
  )
  await assert.rejects(
    () => uploadCloudBackup(CODE, { slots: [] }, { fetchImpl: async () => respond(413, { error: 'package_too_large', message: '单个备份不能超过 16 MB' }) }),
    (error) => error.status === 413 && error.message.includes('16 MB'),
  )
  await assert.rejects(
    () => listCloudBackups(CODE, async () => { throw new Error('offline') }),
    (error) => error.code === 'offline',
  )
})
