import { All, Controller, HttpException, Inject, Module, Req, Res } from '@nestjs/common'
import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { resolve } from 'node:path'
import { requestUrl, sendJson } from '../common/http-response.js'
import { readBody } from '../reporting/reporting.module.js'
import { AdminAuth } from './admin-auth.js'
import { createNotice, editNotice, NoticeInputError, publicFeed } from './notice.js'
import type { Notice } from './notice.js'
import { NoticeStore } from './notice-store.js'
import { ReleaseSync } from './release-sync.js'

const noticesDirectory = () => resolve(process.env.NOTICES_DIR || '.data/notices')
const EMPTY_FEED = { v: 1, release: null, notices: [] }

@Controller('api/notices')
class PublicNoticesController {
  constructor(@Inject(NoticeStore) private readonly store: NoticeStore, @Inject(AdminAuth) private readonly auth: AdminAuth) {}

  @All()
  async feed(@Req() req: IncomingMessage, @Res() res: ServerResponse) {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' }).end()
      return
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.setHeader('Allow', 'GET, OPTIONS'); sendJson(res, 405, { error: 'method_not_allowed' }); return }
    // Without an admin password the feature is off: nothing can be published, so the feed is empty.
    if (!this.auth.enabled) { sendJson(res, 200, EMPTY_FEED); return }
    try { sendJson(res, 200, publicFeed(await this.store.list(), new Date())) }
    catch (error) { sendJson(res, 503, { error: 'notices_unavailable' }, error) }
  }
}

class AdminError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code) }
}

function send(res: ServerResponse, status: number, value?: unknown, headers: Record<string, string> = {}) {
  // Same-origin only: no CORS headers, and nothing here may be cached.
  res.writeHead(status, { 'Cache-Control': 'no-store', ...(value === undefined ? {} : { 'Content-Type': 'application/json; charset=utf-8' }), ...headers })
  res.end(value === undefined ? undefined : JSON.stringify(value))
}

/** CSRF defence for writes: a cross-site form cannot send JSON, and a cross-site fetch carries a foreign Origin. */
function checkWrite(req: IncomingMessage) {
  const type = (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase()
  if (type !== 'application/json') throw new AdminError(415, 'json_required')
  const origin = req.headers.origin
  if (origin === undefined) return
  let host: string | undefined
  try { host = new URL(origin).host } catch { host = undefined }
  if (!host || host !== req.headers.host) throw new AdminError(403, 'origin_mismatch')
}

async function jsonBody(req: IncomingMessage) {
  try { return await readBody(req) } catch (error) {
    const status = error instanceof HttpException ? error.getStatus() : 400
    throw new AdminError(status, status === 413 ? 'payload_too_large' : 'invalid_json')
  }
}

@Controller('api/admin')
class AdminController {
  constructor(
    @Inject(NoticeStore) private readonly store: NoticeStore,
    @Inject(AdminAuth) private readonly auth: AdminAuth,
    @Inject(ReleaseSync) private readonly releases: ReleaseSync,
  ) {}

  @All('*')
  async handle(@Req() req: IncomingMessage, @Res() res: ServerResponse) {
    // Without a password the admin API does not exist.
    if (!this.auth.enabled) { send(res, 404, { error: 'not_found' }); return }
    try {
      const method = req.method ?? 'GET'
      const path = requestUrl(req).pathname.replace(/^\/api\/admin\/?/, '').replace(/\/$/, '')
      if (method !== 'GET' && method !== 'HEAD') checkWrite(req)
      if (method === 'POST' && path === 'login') { await this.login(req, res); return }
      if (method === 'POST' && path === 'logout') { send(res, 204, undefined, { 'Set-Cookie': this.auth.clearedCookie() }); return }
      if (!this.auth.authenticated(req)) throw new AdminError(401, 'unauthorized')
      if (method === 'GET' && path === 'session') { send(res, 204); return }
      if (path === 'notices' && method === 'GET') {
        send(res, 200, { notices: await this.store.list(), sync: { last_sync_at: this.releases.lastSyncAt, last_error: this.releases.lastError } })
        return
      }
      if (path === 'notices' && method === 'POST') { send(res, 201, await this.create(await jsonBody(req))); return }
      if (path === 'releases/sync' && method === 'POST') { send(res, 200, await this.releases.run()); return }
      const item = /^notices\/([^/]+)(?:\/(publish|archive))?$/.exec(path)
      if (item) {
        const [, id, action] = item
        if (action && method === 'POST') { send(res, 200, await this.change(id, notice => this.transition(notice, action))); return }
        if (!action && method === 'PUT') {
          const input = await jsonBody(req)
          send(res, 200, await this.change(id, notice => editNotice(notice, input, new Date())))
          return
        }
        if (!action && method === 'DELETE') { await this.remove(id); send(res, 204); return }
      }
      throw new AdminError(404, 'not_found')
    } catch (error) {
      if (error instanceof AdminError) {
        send(res, error.status, { error: error.code })
      } else if (error instanceof NoticeInputError) {
        send(res, 400, { error: 'invalid_notice', field: error.field })
      } else {
        process.stderr.write(`Notice admin request failed: ${error instanceof Error ? error.message : String(error)}\n`)
        send(res, 500, { error: 'internal_error' })
      }
    }
  }

  private async login(req: IncomingMessage, res: ServerResponse) {
    const client = req.socket.remoteAddress ?? 'unknown'
    const tooMany = () => {
      const locked = this.auth.lockedFor(client)
      if (locked) send(res, 429, { error: 'too_many_attempts' }, { 'Retry-After': String(locked) })
      return locked > 0
    }
    // Checked before reading the body so a locked-out client is turned away cheaply.
    if (tooMany()) return
    const body = await jsonBody(req) as { password?: unknown } | null
    if (typeof body?.password !== 'string') throw new AdminError(400, 'invalid_login')
    // Checked again once the body is in: requests sent in parallel all passed the first check while their bodies were
    // in flight. Nothing awaits between this check and recordFailure, so each guess sees every earlier failure.
    if (tooMany()) return
    if (!this.auth.passwordMatches(body.password)) { this.auth.recordFailure(client); throw new AdminError(401, 'wrong_password') }
    this.auth.recordSuccess(client)
    send(res, 204, undefined, { 'Set-Cookie': this.auth.sessionCookie() })
  }

  private create(input: unknown) {
    const notice = createNotice(input, new Date())
    return this.store.mutate(notices => {
      if (notice.kind === 'release' && notices.some(other => other.kind === 'release' && other.version === notice.version)) {
        throw new AdminError(409, 'version_exists')
      }
      notices.push(notice)
      return notice
    })
  }

  private transition(notice: Notice, action: string): Notice {
    const now = new Date().toISOString()
    if (action === 'archive') return { ...notice, status: 'archived', updated_at: now }
    // Publishing again keeps the original publication time.
    return { ...notice, status: 'published', published_at: notice.status === 'published' ? notice.published_at : now, updated_at: now }
  }

  private change(id: string, update: (notice: Notice) => Notice) {
    return this.store.mutate(notices => {
      const index = notices.findIndex(notice => notice.id === id)
      if (index < 0) throw new AdminError(404, 'not_found')
      return notices[index] = update(notices[index])
    })
  }

  private remove(id: string) {
    return this.store.mutate(notices => {
      const index = notices.findIndex(notice => notice.id === id)
      if (index < 0) throw new AdminError(404, 'not_found')
      notices.splice(index, 1)
    })
  }
}

@Module({
  controllers: [PublicNoticesController, AdminController],
  providers: [
    { provide: AdminAuth, useFactory: () => new AdminAuth() },
    { provide: NoticeStore, useFactory: () => new NoticeStore(noticesDirectory()) },
    { provide: ReleaseSync, useFactory: (store: NoticeStore) => new ReleaseSync(store), inject: [NoticeStore] },
  ],
})
export class NoticesModule implements OnModuleInit, OnModuleDestroy {
  constructor(@Inject(AdminAuth) private readonly auth: AdminAuth, @Inject(ReleaseSync) private readonly releases: ReleaseSync) {}
  onModuleInit() {
    // GitHub is only polled when someone can publish what it finds.
    if (this.auth.enabled) this.releases.start()
  }
  async onModuleDestroy() { await this.releases.stop() }
}
