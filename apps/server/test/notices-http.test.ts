import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppModule } from '../src/app.module.js'
import type { Notice } from '../src/notices/notice.js'
import { ReleaseSync } from '../src/notices/release-sync.js'

const PASSWORD = 'correct horse battery staple'

describe('notices HTTP API', () => {
  let directory: string
  let app: Awaited<ReturnType<typeof NestFactory.create>> | undefined
  let base: string
  let host: string

  async function boot(password: string) {
    vi.stubEnv('ADMIN_PASSWORD', password)
    app = await NestFactory.create(AppModule, { logger: false, bodyParser: false })
    await app.listen(0, '127.0.0.1')
    host = `127.0.0.1:${app.getHttpServer().address().port}`
    base = `http://${host}`
  }

  const write = (path: string, options: { method?: string; body?: unknown; cookie?: string; headers?: Record<string, string> } = {}) =>
    fetch(`${base}/api/admin/${path}`, {
      method: options.method ?? 'POST',
      headers: { 'Content-Type': 'application/json', ...(options.cookie ? { Cookie: options.cookie } : {}), ...options.headers },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    })

  async function login() {
    const response = await write('login', { body: { password: PASSWORD } })
    expect(response.status).toBe(204)
    return response.headers.get('set-cookie')!.split(';')[0]
  }

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'bawang-notices-http-'))
    vi.stubEnv('NOTICES_DIR', directory)
    vi.stubEnv('LOG_DIR', join(directory, 'reporting'))
    for (const key of ['FEISHU_APP_ID', 'FEISHU_APP_SECRET', 'FEISHU_SPREADSHEET_TOKEN']) vi.stubEnv(key, '')
    vi.spyOn(process.stderr, 'write').mockReturnValue(true)
  })

  afterEach(async () => {
    await app?.close()
    app = undefined
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    await rm(directory, { recursive: true, force: true })
  })

  it('without ADMIN_PASSWORD: admin API is 404, nothing is synced and the feed is empty', async () => {
    const start = vi.spyOn(ReleaseSync.prototype, 'start')
    const run = vi.spyOn(ReleaseSync.prototype, 'run')
    await boot('')
    for (const [path, method] of [['login', 'POST'], ['session', 'GET'], ['notices', 'GET'], ['releases/sync', 'POST'], ['notices/x', 'DELETE']]) {
      expect((await write(path, { method, body: method === 'POST' ? { password: '' } : undefined })).status).toBe(404)
    }
    const feed = await fetch(`${base}/api/notices`)
    expect(feed.status).toBe(200)
    expect(await feed.json()).toEqual({ v: 1, release: null, notices: [] })
    expect(start).not.toHaveBeenCalled()
    expect(run).not.toHaveBeenCalled()
    expect(await readdir(directory)).not.toContain('notices.json')
  })

  it('logs in with a signed cookie, rejects wrong passwords and throttles repeated failures', async () => {
    const start = vi.spyOn(ReleaseSync.prototype, 'start')
    await boot(PASSWORD)
    expect(start).toHaveBeenCalledTimes(1)

    expect((await fetch(`${base}/api/admin/session`)).status).toBe(401)
    expect((await fetch(`${base}/api/admin/notices`)).status).toBe(401)
    expect((await write('notices', { body: { kind: 'announcement', title: 'A' } })).status).toBe(401)
    expect((await fetch(`${base}/api/admin/session`, { headers: { Cookie: 'xiaochao_admin=99999999999999.forged' } })).status).toBe(401)

    const response = await write('login', { body: { password: PASSWORD } })
    expect(response.status).toBe(204)
    const cookie = response.headers.get('set-cookie')!
    expect(cookie).toMatch(/^xiaochao_admin=\d+\.[\w-]+; /)
    expect(cookie.split('; ').slice(1).sort()).toEqual(['HttpOnly', 'Max-Age=43200', 'Path=/api/admin', 'SameSite=Strict', 'Secure'])
    const session = cookie.split(';')[0]
    expect((await fetch(`${base}/api/admin/session`, { headers: { Cookie: session } })).status).toBe(204)

    const logout = await write('logout', { cookie: session })
    expect(logout.status).toBe(204)
    expect(logout.headers.get('set-cookie')).toMatch(/^xiaochao_admin=; .*Max-Age=0/)

    for (let attempt = 0; attempt < 5; attempt++) expect((await write('login', { body: { password: 'wrong' } })).status).toBe(401)
    const locked = await write('login', { body: { password: PASSWORD } })
    expect(locked.status).toBe(429)
    expect(Number(locked.headers.get('retry-after'))).toBeGreaterThan(0)
    // An existing session keeps working during the lockout.
    expect((await fetch(`${base}/api/admin/session`, { headers: { Cookie: session } })).status).toBe(204)

    // A session signed under another password is not accepted.
    await app!.close()
    await boot('another password')
    expect((await fetch(`${base}/api/admin/session`, { headers: { Cookie: session } })).status).toBe(401)
  })

  it('throttles wrong passwords sent in parallel, even when their bodies arrive after every request has started', async () => {
    await boot(PASSWORD)
    const [hostname, port] = host.split(':')
    const requests = Array.from({ length: 12 }, (_, index) => {
      const body = JSON.stringify({ password: `wrong ${index}` })
      const req = request({ host: hostname, port: Number(port), path: '/api/admin/login', method: 'POST', agent: false, headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } })
      const status = new Promise<number>((done, fail) => { req.on('response', res => { res.resume(); done(res.statusCode!) }); req.on('error', fail) })
      req.flushHeaders()
      return { req, body, status }
    })
    // Let every handler reach the body read before any password is checked.
    await new Promise(done => setTimeout(done, 200))
    for (const { req, body } of requests) req.end(body)
    const statuses = await Promise.all(requests.map(({ status }) => status))
    expect(statuses.filter(status => status === 401)).toHaveLength(5)
    expect(statuses.filter(status => status === 429)).toHaveLength(7)
    expect((await write('login', { body: { password: PASSWORD } })).status).toBe(429)
  })

  it('rejects cross-origin and non-JSON writes', async () => {
    await boot(PASSWORD)
    const cookie = await login()
    const crossSite = await write('notices', { cookie, body: { kind: 'announcement', title: 'A' }, headers: { Origin: 'https://evil.example' } })
    expect(crossSite.status).toBe(403)
    expect((await write('login', { body: { password: PASSWORD }, headers: { Origin: 'null' } })).status).toBe(403)
    const form = await fetch(`${base}/api/admin/notices`, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'text/plain' }, body: JSON.stringify({ kind: 'announcement', title: 'A' }) })
    expect(form.status).toBe(415)
    expect((await write('logout', { cookie, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })).status).toBe(415)
    const sameOrigin = await write('notices', { cookie, body: { kind: 'announcement', title: 'A' }, headers: { Origin: base } })
    expect(sameOrigin.status).toBe(201)
    expect(await readdir(directory)).toContain('notices.json')
  })

  it('manages notices through their lifecycle and feeds only live content to the public endpoint', async () => {
    await boot(PASSWORD)
    const cookie = await login()
    const create = async (body: Record<string, unknown>) => {
      const response = await write('notices', { cookie, body })
      expect(response.status).toBe(201)
      return await response.json() as Notice
    }
    const publish = async (id: string) => expect((await write(`notices/${id}/publish`, { cookie })).status).toBe(200)

    const old = await create({ kind: 'release', version: '1.9.0', title: 'v1.9.0 已发布', download_url: 'https://example.com/old.apk' })
    const latest = await create({ kind: 'release', version: '1.10.0', title: 'v1.10.0 已发布', body: '新功能', download_url: 'https://example.com/new.apk' })
    const unpublished = await create({ kind: 'release', version: '2.0.0', title: 'v2.0.0 已发布' })
    expect((await write('notices', { cookie, body: { kind: 'release', version: 'v1.10.0', title: '重复' } })).status).toBe(409)
    expect(await (await write('notices', { cookie, body: { kind: 'announcement', title: '' } })).json()).toEqual({ error: 'invalid_notice', field: 'title' })

    const popup = await create({ kind: 'announcement', title: '维护通知', body: '今晚\n维护', url: 'https://example.com/info', link_text: ' 去看看 ' })
    const banner = await create({ kind: 'announcement', title: '横幅', display: 'banner' })
    const future = await create({ kind: 'announcement', title: '未开始', start: new Date(Date.now() + 3600_000).toISOString() })
    const expired = await create({ kind: 'announcement', title: '已过期', end: new Date(Date.now() - 1000).toISOString() })
    const archived = await create({ kind: 'announcement', title: '已下线' })
    await create({ kind: 'announcement', title: '草稿' })
    for (const notice of [old, latest, popup, future, expired, archived]) await publish(notice.id)
    await new Promise(resolve => setTimeout(resolve, 5))
    await publish(banner.id)
    expect((await write(`notices/${archived.id}/archive`, { cookie })).status).toBe(200)

    const edited = await write(`notices/${popup.id}`, { cookie, method: 'PUT', body: { title: '维护通知（更新）', status: 'draft' } })
    expect(edited.status).toBe(200)
    expect(await edited.json()).toMatchObject({ title: '维护通知（更新）', status: 'published' })
    expect((await write(`notices/${popup.id}`, { cookie, method: 'PUT', body: { url: 'javascript:alert(1)' } })).status).toBe(400)
    const longLabel = await write(`notices/${popup.id}`, { cookie, method: 'PUT', body: { link_text: '字'.repeat(13) } })
    expect(longLabel.status).toBe(400)
    expect(await longLabel.json()).toEqual({ error: 'invalid_notice', field: 'link_text' })
    expect((await write(`notices/${popup.id}`, { cookie, method: 'PUT', body: { link_text: '字'.repeat(13) } })).status).toBe(400)
    expect((await write(`notices/${latest.id}`, { cookie, method: 'PUT', body: { link_text: '去看看' } })).status).toBe(400)
    expect((await write('notices/missing', { cookie, method: 'PUT', body: { title: 'x' } })).status).toBe(404)
    expect((await write('notices/missing/publish', { cookie })).status).toBe(404)

    const feedResponse = await fetch(`${base}/api/notices`)
    expect(feedResponse.headers.get('access-control-allow-origin')).toBe('*')
    expect(feedResponse.headers.get('cache-control')).toBe('no-cache')
    const feed = await feedResponse.json()
    const published = (await (await fetch(`${base}/api/admin/notices`, { headers: { Cookie: cookie } })).json()).notices as Notice[]
    const publishedAt = (id: string) => published.find(notice => notice.id === id)!.published_at
    expect(feed).toEqual({
      v: 1,
      release: { id: latest.id, version: '1.10.0', title: 'v1.10.0 已发布', body: '新功能', download_url: 'https://example.com/new.apk', published_at: publishedAt(latest.id) },
      notices: [
        { id: banner.id, title: '横幅', body: '', display: 'banner', published_at: publishedAt(banner.id) },
        { id: popup.id, title: '维护通知（更新）', body: '今晚\n维护', url: 'https://example.com/info', link_text: '去看看', display: 'popup', published_at: publishedAt(popup.id) },
      ],
    })
    expect(JSON.stringify(feed)).not.toContain(unpublished.id)

    const listing = await (await fetch(`${base}/api/admin/notices`, { headers: { Cookie: cookie } })).json()
    expect(listing.notices).toHaveLength(9)
    expect(listing.sync).toEqual({ last_sync_at: null, last_error: null })

    expect((await write(`notices/${latest.id}`, { cookie, method: 'DELETE' })).status).toBe(204)
    expect((await write(`notices/${latest.id}`, { cookie, method: 'DELETE' })).status).toBe(404)
    expect((await (await fetch(`${base}/api/notices`)).json()).release.version).toBe('1.9.0')
    const preflight = await fetch(`${base}/api/notices`, { method: 'OPTIONS' })
    expect(preflight.status).toBe(204)
    expect(preflight.headers.get('access-control-allow-origin')).toBe('*')
  })

  it('runs a release sync on request', async () => {
    await boot(PASSWORD)
    const cookie = await login()
    const run = vi.spyOn(app!.get(ReleaseSync), 'run').mockResolvedValue({ created: ['1.1.0'], last_error: null })
    const response = await write('releases/sync', { cookie })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ created: ['1.1.0'], last_error: null })
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('serves notices already stored on disk', async () => {
    const stamp = new Date().toISOString()
    const stored: Notice[] = [
      { id: 'r1', kind: 'release', version: '1.1.0', title: 'v1.1.0 已发布', body: '', display: 'popup', status: 'published', created_at: stamp, updated_at: stamp, published_at: stamp },
      { id: 'r2', kind: 'release', version: '1.2.0', title: 'v1.2.0 已发布', body: '', display: 'popup', status: 'archived', created_at: stamp, updated_at: stamp, published_at: stamp },
    ]
    await writeFile(join(directory, 'notices.json'), JSON.stringify(stored))
    await boot(PASSWORD)
    const feed = await (await fetch(`${base}/api/notices`)).json()
    expect(feed.release).toEqual({ id: 'r1', version: '1.1.0', title: 'v1.1.0 已发布', body: '', published_at: stamp })
    expect(feed.notices).toEqual([])
  })
})
