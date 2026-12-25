import { createHash, randomBytes } from 'node:crypto'
import { mkdir, readdir, readFile, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { writeAtomic } from '../reporting/report-store.js'

// Crockford base32: no I/L/O/U, so a sync code read from a screenshot can be typed without ambiguity.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const CODE_LENGTH = 24
const CODE = /^[0-9A-HJKMNP-TV-Z]{24}$/
const META = 'meta.json'

export interface SyncBackup {
  id: string
  name: string
  at: number
  bytes: number
  slots: number
  createdAt: number
}

export interface SyncAccount {
  createdAt: number
  updatedAt: number
  backups: SyncBackup[]
}

export class SyncStoreError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) {
    super(message)
    this.name = 'SyncStoreError'
  }
}

/** A 24-character code over 32 symbols: 120 bits, and 256 is a multiple of 32 so one byte is unbiased. */
export function createSyncCode(bytes: (length: number) => Buffer = randomBytes) {
  const random = bytes(CODE_LENGTH)
  let code = ''
  for (let index = 0; index < CODE_LENGTH; index += 1) code += ALPHABET[random[index] & 31]
  return code
}

export function normalizeSyncCode(value: unknown) {
  // Crockford folds the letters its alphabet omits, so a code copied as O/I/L can still be typed back in.
  const compact = String(value ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '')
    .replace(/O/g, '0').replace(/[IL]/g, '1')
  return CODE.test(compact) ? compact : null
}

export function formatSyncCode(value: unknown) {
  const code = normalizeSyncCode(value)
  return code ? code.match(/.{4}/g)!.join('-') : ''
}

/** Only the hash is written to disk; a leaked directory listing does not reveal a usable code. */
export function syncAccountKey(code: string) {
  return createHash('sha256').update(`xiaochao-sync:${code}`).digest('hex')
}

const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

function validBackup(value: unknown): value is SyncBackup {
  if (!isObject(value)) return false
  return typeof value.id === 'string' && /^[a-f0-9]{18}$/.test(value.id)
    && typeof value.name === 'string' && value.name.length <= 80
    && Number.isFinite(value.at) && Number.isFinite(value.bytes) && Number.isFinite(value.slots) && Number.isFinite(value.createdAt)
}

export interface SyncStoreOptions {
  maxBackups?: number
  maxBytes?: number
  maxAccountBytes?: number
  maxTotalBytes?: number
  ttlMs?: number
  now?: () => number
}

/**
 * Cloud backups keyed by a sync code. The package is stored as an opaque JSON string: the server never reads save
 * slots, so a format change in the client cannot break the backup service.
 */
export class SyncStore {
  private readonly maxBackups: number
  private readonly maxBytes: number
  private readonly maxAccountBytes: number
  private readonly maxTotalBytes: number
  private readonly ttlMs: number
  private readonly now: () => number
  private readonly tails = new Map<string, Promise<unknown>>()

  constructor(private readonly directory: string, options: SyncStoreOptions = {}) {
    this.maxBackups = Math.max(1, Math.floor(options.maxBackups ?? 3))
    this.maxBytes = Math.max(1024, Math.floor(options.maxBytes ?? 16 * 1024 * 1024))
    // A package limit alone lets one burst write maxBackups × maxBytes; cap the account's whole footprint too.
    this.maxAccountBytes = Math.max(this.maxBytes, Math.floor(options.maxAccountBytes ?? this.maxBackups * this.maxBytes))
    this.maxTotalBytes = Math.max(0, Math.floor(options.maxTotalBytes ?? 2 * 1024 * 1024 * 1024))
    this.ttlMs = Math.max(60_000, Math.floor(options.ttlMs ?? 90 * 24 * 60 * 60 * 1000))
    this.now = options.now ?? Date.now
    void this.sweep().catch(() => {})
    // Accounts are only read when someone uses their code, so abandoned ones need their own periodic sweep.
    const timer = setInterval(() => { void this.sweep().catch(() => {}) }, 60 * 60 * 1000)
    timer.unref?.()
  }

  /** Drops expired packages and removes accounts whose last activity is past the TTL. */
  async sweep(): Promise<void> {
    let entries
    try { entries = await readdir(this.directory, { withFileTypes: true }) } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
      throw error
    }
    const cutoff = this.now() - this.ttlMs
    // Share the account's serial chain with uploads/listings, so a sweep cannot persist a stale index mid-put.
    await Promise.all(entries.filter((entry) => entry.isDirectory()).map((entry) => this.serial(entry.name, async () => {
      const directory = join(this.directory, entry.name)
      let text: string
      try { text = await readFile(join(directory, META), 'utf8') } catch { return }
      let value: unknown
      try { value = JSON.parse(text) } catch { return }
      if (!isObject(value) || !Array.isArray(value.backups)) return
      const meta = value as unknown as SyncAccount
      const expired = meta.backups.filter((backup) => validBackup(backup) && backup.createdAt < cutoff)
      const kept = meta.backups.filter((backup) => !expired.includes(backup))
      if (expired.length) await Promise.all(expired.map((backup) => rm(join(directory, `backup-${backup.id}.json`), { force: true })))
      const lastActivity = Math.max(meta.updatedAt || 0, meta.createdAt || 0, ...kept.map((backup) => backup.createdAt))
      if (!kept.length && lastActivity < cutoff) {
        await rm(directory, { recursive: true, force: true })
        return
      }
      if (expired.length) {
        meta.backups = kept
        meta.updatedAt = this.now()
        await this.persist(directory, meta)
      }
    })))
  }

  private accountDirectory(code: string) {
    return join(this.directory, syncAccountKey(code))
  }

  private serial<T>(key: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(key) || Promise.resolve()
    const next = previous.then(operation)
    const tail = next.catch(() => {})
    this.tails.set(key, tail)
    // A settled chain has no one waiting on it: drop it instead of keeping one promise per code forever.
    void tail.then(() => { if (this.tails.get(key) === tail) this.tails.delete(key) })
    return next
  }

  private async persist(directory: string, meta: SyncAccount) {
    await writeAtomic(directory, META, `${JSON.stringify(meta)}\n`)
  }

  /** Bytes held by every stored package; the server's disk is shared with reporting and notices. */
  private async totalBytes() {
    let entries
    try { entries = await readdir(this.directory, { withFileTypes: true }) } catch { return 0 }
    let total = 0
    await Promise.all(entries.filter((entry) => entry.isDirectory()).map(async (entry) => {
      const directory = join(this.directory, entry.name)
      let files
      try { files = await readdir(directory) } catch { return }
      await Promise.all(files.filter((file) => file.startsWith('backup-')).map(async (file) => {
        try { total += (await stat(join(directory, file))).size } catch {}
      }))
    }))
    return total
  }

  private async load(code: string) {
    const directory = this.accountDirectory(code)
    let text: string
    try {
      text = await readFile(join(directory, META), 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new SyncStoreError(401, 'invalid_code', '同步码不存在或已失效')
      throw error
    }
    let value: unknown
    try { value = JSON.parse(text) } catch { throw new SyncStoreError(500, 'corrupt_account', '云端备份索引损坏') }
    if (!isObject(value) || !Array.isArray(value.backups) || !value.backups.every(validBackup)) {
      throw new SyncStoreError(500, 'corrupt_account', '云端备份索引损坏')
    }
    const meta = value as unknown as SyncAccount
    const cutoff = this.now() - this.ttlMs
    const expired = meta.backups.filter((backup) => backup.createdAt < cutoff)
    if (expired.length) {
      meta.backups = meta.backups.filter((backup) => backup.createdAt >= cutoff)
      await Promise.all(expired.map((backup) => rm(join(directory, `backup-${backup.id}.json`), { force: true })))
      meta.updatedAt = this.now()
      await this.persist(directory, meta)
    }
    return { directory, meta }
  }

  async create(): Promise<{ code: string; formatted: string }> {
    await mkdir(this.directory, { recursive: true })
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const code = createSyncCode()
      const directory = this.accountDirectory(code)
      try {
        await mkdir(directory)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') continue
        throw error
      }
      const at = this.now()
      const meta: SyncAccount = { createdAt: at, updatedAt: at, backups: [] }
      await this.persist(directory, meta)
      return { code, formatted: formatSyncCode(code) }
    }
    throw new SyncStoreError(503, 'code_unavailable', '暂时无法生成同步码，请稍后再试')
  }

  list(code: string): Promise<SyncBackup[]> {
    return this.serial(syncAccountKey(code), async () => (await this.load(code)).meta.backups.slice().sort((a, b) => b.createdAt - a.createdAt))
  }

  put(code: string, { name, slots, packageText }: { name: string; slots: number; packageText: string }): Promise<SyncBackup> {
    return this.serial(syncAccountKey(code), async () => {
      const bytes = Buffer.byteLength(packageText)
      if (bytes > this.maxBytes) {
        const limit = this.maxBytes >= 1024 * 1024 ? `${Math.floor(this.maxBytes / 1024 / 1024)} MB` : `${Math.floor(this.maxBytes / 1024)} KB`
        throw new SyncStoreError(413, 'package_too_large', `单个备份不能超过 ${limit}`)
      }
      const { directory, meta } = await this.load(code)
      const at = this.now()
      const backup: SyncBackup = {
        id: randomBytes(9).toString('hex'), name, at, bytes, slots, createdAt: at,
      }
      if (this.maxTotalBytes && (await this.totalBytes()) + bytes > this.maxTotalBytes) {
        throw new SyncStoreError(507, 'storage_full', '云备份服务器空间不足，请稍后再试')
      }
      // Decide the retained set before writing, so a refused upload leaves no orphan file behind.
      const kept = [...meta.backups, backup].sort((a, b) => b.createdAt - a.createdAt).slice(0, this.maxBackups)
      const totalBytes = kept.reduce((sum, item) => sum + item.bytes, 0)
      if (totalBytes > this.maxAccountBytes) {
        throw new SyncStoreError(409, 'account_full', '云备份空间不足，请先删除旧备份')
      }
      await writeAtomic(directory, `backup-${backup.id}.json`, packageText)
      const removed = meta.backups.filter((item) => !kept.some((next) => next.id === item.id))
      await Promise.all(removed.map((item) => rm(join(directory, `backup-${item.id}.json`), { force: true })))
      meta.backups = kept
      meta.updatedAt = at
      await this.persist(directory, meta)
      return { ...backup }
    })
  }

  get(code: string, id: string): Promise<{ backup: SyncBackup; packageText: string }> {
    return this.serial(syncAccountKey(code), async () => {
      const { directory, meta } = await this.load(code)
      const backup = meta.backups.find((item) => item.id === id)
      if (!backup) throw new SyncStoreError(404, 'backup_not_found', '云备份不存在或已过期')
      try {
        return { backup, packageText: await readFile(join(directory, `backup-${backup.id}.json`), 'utf8') }
      } catch {
        throw new SyncStoreError(404, 'backup_not_found', '云备份不存在或已过期')
      }
    })
  }

  remove(code: string, id: string): Promise<SyncBackup> {
    return this.serial(syncAccountKey(code), async () => {
      const { directory, meta } = await this.load(code)
      const backup = meta.backups.find((item) => item.id === id)
      if (!backup) throw new SyncStoreError(404, 'backup_not_found', '云备份不存在或已过期')
      await rm(join(directory, `backup-${backup.id}.json`), { force: true })
      meta.backups = meta.backups.filter((item) => item.id !== id)
      meta.updatedAt = this.now()
      await this.persist(directory, meta)
      return backup
    })
  }

  removeAccount(code: string): Promise<void> {
    return this.serial(syncAccountKey(code), async () => {
      const directory = this.accountDirectory(code)
      try {
        await readFile(join(directory, META), 'utf8')
      } catch {
        throw new SyncStoreError(401, 'invalid_code', '同步码不存在或已失效')
      }
      await rm(directory, { recursive: true, force: true })
    })
  }
}