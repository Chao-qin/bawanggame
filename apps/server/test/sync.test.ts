import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppModule } from '../src/app.module.js'
import { normalizeSyncCode, SyncStore, SyncStoreError } from '../src/sync/sync-store.js'

const packageOf = (count = 1) => ({
  format: 'xiaochao-save-package', formatVersion: 2, app: 'xiaochao', profile: {}, settings: {},
  slots: Array.from({ length: count }, (_, index) => ({ platform: 'libretro', gameKey: `game-${index}.nes`, gameName: 'Game', slot: '电池存档', at: 1, files: [] })),
})

describe('cloud backup HTTP API', () => {
  let app: Awaited<ReturnType<typeof NestFactory.create>> | undefined
  let directory = ''

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'xiaochao-sync-'))
    vi.stubEnv('SYNC_DIR', directory)
    vi.stubEnv('SYNC_MAX_BYTES', '2048')
    app = await NestFactory.create(AppModule, { logger: false, bodyParser: false })
    await app.listen(0, '127.0.0.1')
  })

  afterEach(async () => {
    await app?.close()
    app = undefined
    await rm(directory, { recursive: true, force: true })
    vi.unstubAllEnvs()
  })

  async function base() {
    const address = app!.getHttpServer().address()
    if (!address || typeof address === 'string') throw new Error('expected a TCP listener')
    return `http://127.0.0.1:${address.port}`
  }

  async function call(path: string, { method = 'GET', code = '', body }: { method?: string; code?: string; body?: unknown } = {}) {
    const response = await fetch(`${await base()}${path}`, {
      method,
      headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(code ? { Authorization: `Bearer ${code}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await response.text()
    return { status: response.status, body: text ? JSON.parse(text) : null, response }
  }

  it('creates an account, uploads, lists, downloads and deletes a package', async () => {
    const created = await call('/__sync', { method: 'POST' })
    expect(created.status).toBe(201)
    expect(created.body.formatted).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){5}$/)
    const code = created.body.code

    expect((await call('/__sync', { code })).body.backups).toEqual([])
    const uploaded = await call('/__sync/backups', { method: 'POST', code, body: { name: '手机备份', slots: 1, package: packageOf() } })
    expect(uploaded.status).toBe(201)
    expect(uploaded.body.backup).toMatchObject({ name: '手机备份', slots: 1 })
    expect(uploaded.body.backup.bytes).toBeGreaterThan(50)

    const listed = await call('/__sync', { code })
    expect(listed.body.backups).toHaveLength(1)
    const id = listed.body.backups[0].id
    const downloaded = await call(`/__sync/backups/${id}`, { code })
    expect(downloaded.status).toBe(200)
    expect(downloaded.body.format).toBe('xiaochao-save-package')

    expect((await call(`/__sync/backups/${id}`, { method: 'DELETE', code })).status).toBe(200)
    expect((await call(`/__sync/backups/${id}`, { code })).status).toBe(404)
  })

  it('rejects a missing code, an invalid id and an oversized package', async () => {
    expect((await call('/__sync')).status).toBe(401)
    const created = await call('/__sync', { method: 'POST' })
    expect((await call('/__sync/backups/not-an-id', { code: created.body.code })).status).toBe(404)
    const oversized = { ...packageOf(), padding: 'x'.repeat(4096) }
    expect((await call('/__sync/backups', { method: 'POST', code: created.body.code, body: { name: '大包', slots: 1, package: oversized } })).status).toBe(413)
  })

  it('keeps route limits independent', async () => {
    const created = await call('/__sync', { method: 'POST' })
    for (let index = 0; index < 8; index += 1) await call('/__sync', { code: created.body.code })
    // The eight list reads must not consume the five-create budget.
    expect((await call('/__sync', { method: 'POST' })).status).toBe(201)
  })

  it('blocks the sixth account creation from one address', async () => {
    for (let index = 0; index < 5; index += 1) expect((await call('/__sync', { method: 'POST' })).status).toBe(201)
    expect((await call('/__sync', { method: 'POST' })).status).toBe(429)
  })

  it('shares one delete budget across different backup ids', async () => {
    const created = await call('/__sync', { method: 'POST' })
    for (let index = 0; index < 60; index += 1) {
      const id = String(index).padStart(18, '0')
      await call(`/__sync/backups/${id}`, { method: 'DELETE', code: created.body.code })
    }
    // A per-URL key would never trip; the route key must answer 429 on the next id.
    expect((await call(`/__sync/backups/${'9'.repeat(18)}`, { method: 'DELETE', code: created.body.code })).status).toBe(429)
  })

  it('folds Crockford look-alike letters back into digits', () => {
    expect(normalizeSyncCode('oooo-oooo-oooo-oooo-oooo-oooo')).toBe('0'.repeat(24))
    expect(normalizeSyncCode('iiii-iiii-iiii-iiii-iiii-iiii')).toBe('1'.repeat(24))
    expect(normalizeSyncCode('llll-llll-llll-llll-llll-llll')).toBe('1'.repeat(24))
  })

  it('deletes the whole account', async () => {
    const created = await call('/__sync', { method: 'POST' })
    expect((await call('/__sync', { method: 'DELETE', code: created.body.code })).status).toBe(200)
    expect((await call('/__sync', { code: created.body.code })).status).toBe(401)
  })
})

describe('SyncStore retention and expiry', () => {
  let directory = ''
  let now = 0

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'xiaochao-sync-store-'))
    now = 1_700_000_000_000
  })

  afterEach(async () => rm(directory, { recursive: true, force: true }))

  it('keeps the newest three backups', async () => {
    const store = new SyncStore(directory, { maxBackups: 3, maxBytes: 4096, now: () => now })
    const { code } = await store.create()
    for (let index = 0; index < 4; index += 1) {
      now += 1
      await store.put(code, { name: `backup-${index}`, slots: 1, packageText: JSON.stringify(packageOf()) })
    }
    const list = await store.list(code)
    expect(list.map((item) => item.name)).toEqual(['backup-3', 'backup-2', 'backup-1'])
  })

  it('caps the whole account footprint across uploads', async () => {
    const store = new SyncStore(directory, { maxBackups: 3, maxBytes: 1024, maxAccountBytes: 1500, now: () => now })
    const { code } = await store.create()
    await store.put(code, { name: 'one', slots: 1, packageText: 'x'.repeat(800) })
    await expect(store.put(code, { name: 'two', slots: 1, packageText: 'x'.repeat(800) })).rejects.toMatchObject({ status: 409, code: 'account_full' })
    expect(await store.list(code)).toHaveLength(1)
  })

  it('refuses new packages when the shared disk budget is exhausted', async () => {
    const store = new SyncStore(directory, { maxBackups: 3, maxBytes: 1024, maxAccountBytes: 2048, maxTotalBytes: 1500, now: () => now })
    const first = await store.create()
    const second = await store.create()
    await store.put(first.code, { name: 'one', slots: 1, packageText: 'x'.repeat(800) })
    await expect(store.put(second.code, { name: 'two', slots: 1, packageText: 'x'.repeat(800) })).rejects.toMatchObject({ status: 507, code: 'storage_full' })
  })

  it('rotates old packages instead of refusing when the account cap allows it', async () => {
    const store = new SyncStore(directory, { maxBackups: 3, maxBytes: 1024, maxAccountBytes: 3000, now: () => now })
    const { code } = await store.create()
    for (let index = 0; index < 4; index += 1) {
      now += 1
      await store.put(code, { name: `p-${index}`, slots: 1, packageText: 'x'.repeat(800) })
    }
    expect((await store.list(code)).map((item) => item.name)).toEqual(['p-3', 'p-2', 'p-1'])
  })

  it('drops backups after the TTL and rejects a package over the byte limit', async () => {
    const store = new SyncStore(directory, { maxBackups: 3, maxBytes: 1024, ttlMs: 60_000, now: () => now })
    const { code } = await store.create()
    await expect(store.put(code, { name: 'big', slots: 1, packageText: 'x'.repeat(2000) })).rejects.toMatchObject({ status: 413 })
    await store.put(code, { name: 'ok', slots: 1, packageText: '{"a":1}' })
    now += 60_001
    expect(await store.list(code)).toEqual([])
  })

  it('sweeps an abandoned account from disk after the TTL', async () => {
    const store = new SyncStore(directory, { ttlMs: 60_000, now: () => now })
    const { code } = await store.create()
    await store.put(code, { name: 'old', slots: 1, packageText: '{"a":1}' })
    now += 60_001
    await store.sweep()
    expect(await readdir(directory)).toEqual([])
  })

  it('does not reveal whether a code exists', async () => {
    const store = new SyncStore(directory, { now: () => now })
    await expect(store.list('AAAA-BBBB-CCCC-DDDD-EEEE-FFFF')).rejects.toBeInstanceOf(SyncStoreError)
    await expect(store.list('AAAA-BBBB-CCCC-DDDD-EEEE-FFFF')).rejects.toMatchObject({ status: 401 })
  })
})