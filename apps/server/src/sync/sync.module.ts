import { Controller, Delete, Get, Inject, Module, Param, Post, Req, Res } from '@nestjs/common'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { resolve } from 'node:path'
import { clientAddress } from '../common/http-response.js'
import { readBody } from '../reporting/reporting.module.js'
import { normalizeSyncCode, SyncStore, SyncStoreError } from './sync-store.js'

const MAX_PACKAGE_BYTES = 16 * 1024 * 1024
const BODY_OVERHEAD = 1 * 1024 * 1024
const ID = /^[a-f0-9]{18}$/

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  res.end(JSON.stringify(body))
}

function codeOf(req: IncomingMessage) {
  const authorization = String(req.headers.authorization || '')
  const token = authorization.toLowerCase().startsWith('bearer ') ? authorization.slice(7) : ''
  return normalizeSyncCode(token)
}

/** A small in-memory limiter: the service is single-instance, and the store is the durable record. */
class RateLimiter {
  private readonly hits = new Map<string, number[]>()
  allow(key: string, max: number, windowMs: number, now = Date.now()) {
    const recent = (this.hits.get(key) || []).filter((at) => now - at < windowMs)
    if (recent.length >= max) {
      this.hits.set(key, recent)
      return false
    }
    recent.push(now)
    this.hits.set(key, recent)
    if (this.hits.size > 5000) for (const [entry, times] of this.hits) if (!times.some((at) => now - at < windowMs)) this.hits.delete(entry)
    return true
  }
}

@Controller()
class SyncController {
  private readonly limiter = new RateLimiter()

  constructor(@Inject(SyncStore) private readonly store: SyncStore) {}

  private limited(req: IncomingMessage, res: ServerResponse, max: number, windowMs: number, route: string) {
    // Each route has its own budget; otherwise a normal create → list → upload → list flow spends the create quota.
    // The key uses the route template, not the URL: `/backups/:id` must share one bucket instead of one per id.
    if (this.limiter.allow(`${req.method} ${route} ${clientAddress(req)}`, max, windowMs)) return false
    json(res, 429, { error: 'rate_limited', message: '操作太频繁，请稍后再试' })
    return true
  }

  private async guarded(res: ServerResponse, operation: () => Promise<void>) {
    try {
      await operation()
    } catch (error) {
      if (error instanceof SyncStoreError) return json(res, error.status, { error: error.code, message: error.message })
      const status = Number((error as { status?: number })?.status) || 500
      if (status >= 500) console.error('cloud backup failed', error instanceof Error ? error.stack : String(error))
      return json(res, status, { error: status === 413 ? 'package_too_large' : 'sync_failed', message: status === 413 ? '备份包太大' : '云端备份操作失败' })
    }
  }

  @Post('__sync')
  create(@Req() req: IncomingMessage, @Res() res: ServerResponse) {
    if (this.limited(req, res, 5, 10 * 60 * 1000, '__sync:create')) return
    return this.guarded(res, async () => {
      const account = await this.store.create()
      json(res, 201, account)
    })
  }

  @Get('__sync')
  list(@Req() req: IncomingMessage, @Res() res: ServerResponse) {
    if (this.limited(req, res, 120, 60 * 1000, '__sync:list')) return
    return this.guarded(res, async () => {
      const code = codeOf(req)
      if (!code) return json(res, 401, { error: 'invalid_code', message: '同步码不存在或已失效' })
      json(res, 200, { backups: await this.store.list(code) })
    })
  }

  @Post('__sync/backups')
  upload(@Req() req: IncomingMessage, @Res() res: ServerResponse) {
    if (this.limited(req, res, 30, 60 * 1000, '__sync:upload')) return
    return this.guarded(res, async () => {
      const code = codeOf(req)
      if (!code) return json(res, 401, { error: 'invalid_code', message: '同步码不存在或已失效' })
      const body = await readBody(req, { limit: MAX_PACKAGE_BYTES + BODY_OVERHEAD, timeout: 60_000 }) as Record<string, unknown>
      if (!body || typeof body !== 'object' || !body.package || typeof body.package !== 'object') {
        return json(res, 400, { error: 'invalid_package', message: '备份包格式不正确' })
      }
      const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 80) : '云备份'
      const slots = Number.isInteger(body.slots) ? Math.max(0, Math.min(10_000, Number(body.slots))) : 0
      const packageText = JSON.stringify(body.package)
      json(res, 201, { backup: await this.store.put(code, { name, slots, packageText }) })
    })
  }

  @Get('__sync/backups/:id')
  download(@Req() req: IncomingMessage, @Param('id') id: string, @Res() res: ServerResponse) {
    if (this.limited(req, res, 120, 60 * 1000, '__sync:download')) return
    return this.guarded(res, async () => {
      const code = codeOf(req)
      if (!code) return json(res, 401, { error: 'invalid_code', message: '同步码不存在或已失效' })
      if (!ID.test(id)) return json(res, 404, { error: 'backup_not_found', message: '云备份不存在或已过期' })
      const found = await this.store.get(code, id)
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': String(Buffer.byteLength(found.packageText)),
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      })
      res.end(found.packageText)
    })
  }

  @Delete('__sync/backups/:id')
  remove(@Req() req: IncomingMessage, @Param('id') id: string, @Res() res: ServerResponse) {
    if (this.limited(req, res, 60, 60 * 1000, '__sync:remove')) return
    return this.guarded(res, async () => {
      const code = codeOf(req)
      if (!code) return json(res, 401, { error: 'invalid_code', message: '同步码不存在或已失效' })
      if (!ID.test(id)) return json(res, 404, { error: 'backup_not_found', message: '云备份不存在或已过期' })
      await this.store.remove(code, id)
      json(res, 200, { ok: true })
    })
  }

  @Delete('__sync')
  removeAccount(@Req() req: IncomingMessage, @Res() res: ServerResponse) {
    if (this.limited(req, res, 10, 60 * 1000, '__sync:remove-account')) return
    return this.guarded(res, async () => {
      const code = codeOf(req)
      if (!code) return json(res, 401, { error: 'invalid_code', message: '同步码不存在或已失效' })
      await this.store.removeAccount(code)
      json(res, 200, { ok: true })
    })
  }
}

const syncDirectory = () => resolve(process.env.SYNC_DIR || '.data/cloud-backups')

@Module({
  controllers: [SyncController],
  providers: [{
    provide: SyncStore,
    useFactory: () => new SyncStore(syncDirectory(), {
      maxBackups: Number(process.env.SYNC_MAX_BACKUPS) || 3,
      maxBytes: Number(process.env.SYNC_MAX_BYTES) || MAX_PACKAGE_BYTES,
      maxAccountBytes: Number(process.env.SYNC_ACCOUNT_BYTES) || undefined,
      maxTotalBytes: Number(process.env.SYNC_TOTAL_BYTES) || undefined,
      ttlMs: (Number(process.env.SYNC_TTL_DAYS) || 90) * 24 * 60 * 60 * 1000,
    }),
  }],
})
export class SyncModule {}