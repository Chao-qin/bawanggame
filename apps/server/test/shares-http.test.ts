import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import type { IncomingMessage } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppModule } from '../src/app.module.js'
import { PER_WINDOW, shareAddress } from '../src/shares/shares.module.js'

const route = '/play/j2me/%E4%BB%99%E5%89%91.jar?tab=j2me&name=%E4%BB%99%E5%89%91&src=store&id=12'

const request = (remoteAddress: string, headers: Record<string, string> = {}) =>
  ({ socket: { remoteAddress }, headers }) as unknown as IncomingMessage

describe('share rate-limit address', () => {
  it('uses Cloudflare\'s address only from the loopback nginx peer', () => {
    expect(shareAddress(request('127.0.0.1', { 'cf-connecting-ip': ' 203.0.113.7 ' }))).toBe('203.0.113.7')
    expect(shareAddress(request('198.51.100.9', { 'cf-connecting-ip': '203.0.113.7' }))).toBe('198.51.100.9')
    expect(shareAddress(request('127.0.0.1'))).toBe('127.0.0.1')
  })
})

describe('short share links HTTP', () => {
  let directory: string
  let app: Awaited<ReturnType<typeof NestFactory.create>> | undefined
  let base = ''

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'bawang-shares-http-'))
    vi.stubEnv('SHARE_DIR', join(directory, 'shares'))
    vi.stubEnv('NOTICES_DIR', join(directory, 'notices'))
    vi.stubEnv('LOG_DIR', join(directory, 'reporting'))
    vi.stubEnv('SITE_URL', '')
    vi.stubEnv('RENDER_EXTERNAL_URL', '')
    vi.stubEnv('SHORT_URL_ORIGIN', '')
    vi.stubEnv('ADMIN_PASSWORD', '')
    for (const key of ['FEISHU_APP_ID', 'FEISHU_APP_SECRET', 'FEISHU_SPREADSHEET_TOKEN']) vi.stubEnv(key, '')
    vi.spyOn(process.stderr, 'write').mockReturnValue(true)
    app = await NestFactory.create(AppModule, { logger: false, bodyParser: false })
    await app.listen(0, '127.0.0.1')
    base = `http://127.0.0.1:${app.getHttpServer().address().port}`
  })

  afterEach(async () => {
    await app?.close()
    app = undefined
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    await rm(directory, { recursive: true, force: true })
  })

  const post = (body: unknown, origin: string | null = base, headers: Record<string, string> = {}) =>
    fetch(`${base}/api/share-links`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(origin ? { Origin: origin } : {}), ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })

  it('creates an idempotent short link and redirects to the play route', async () => {
    const response = await post({ route })
    expect(response.status).toBe(200)
    const link = await response.json() as { code: string; route: string; url: string; created_at: string }
    expect(link.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{7}$/)
    expect(link.route).toBe(route)
    expect(link.url).toBe(`${base}/s/${link.code}`)
    expect(link.created_at).toBeTruthy()

    const again = await (await post({ route })).json() as { code: string }
    expect(again.code).toBe(link.code)

    const redirect = await fetch(link.url, { redirect: 'manual' })
    expect(redirect.status).toBe(302)
    expect(redirect.headers.get('location')).toBe(`${base}/#${route}`)
    expect(redirect.headers.get('cache-control')).toBe('no-store')

    const head = await fetch(link.url, { method: 'HEAD', redirect: 'manual' })
    expect(head.status).toBe(302)
    expect(head.headers.get('location')).toBe(`${base}/#${route}`)
  })

  it('keeps production short links off the App Links host even when SHORT_URL_ORIGIN is unset', async () => {
    vi.stubEnv('SITE_URL', 'https://bawanggame.asia')
    const link = await (await post({ route })).json() as { code: string; url: string }
    expect(link.url).toBe(`https://www.bawanggame.asia/s/${link.code}`)
  })

  it('mints short URLs on the configured short host while redirecting to the canonical request origin', async () => {
    vi.stubEnv('SHORT_URL_ORIGIN', 'https://www.bawanggame.asia')
    const link = await (await post({ route })).json() as { code: string; url: string }
    expect(link.url).toBe(`https://www.bawanggame.asia/s/${link.code}`)

    const redirect = await fetch(`${base}/s/${link.code}`, { redirect: 'manual' })
    expect(redirect.headers.get('location')).toBe(`${base}/#${route}`)
  })

  it('answers unknown codes with a readable 404 and refuses other methods', async () => {
    const missing = await fetch(`${base}/s/ZZZZZZZ`)
    expect(missing.status).toBe(404)
    expect(missing.headers.get('x-robots-tag')).toBe('noindex')
    const html = await missing.text()
    expect(html).toContain('这个短链已失效')
    expect(html).toContain(`${base}/#/library`)

    const created = await (await post({ route })).json() as { url: string }
    const code = created.url.split('/').pop()!
    const rejected = await fetch(`${base}/s/${code}`, { method: 'POST' })
    expect(rejected.status).toBe(405)
    expect(rejected.headers.get('allow')).toBe('GET, HEAD')
  })

  it('validates the route and rejects malformed bodies', async () => {
    for (const [body, field] of [
      [{ route: '/play/j2me/a.jar?src=jar&local=1' }, 'local'],
      [{ route: '/play/j2me/a.jar?src=store' }, 'id'],
      [{ route: 'https://evil.example/anything' }, 'route'],
      [{}, 'route'],
    ] as const) {
      const response = await post(body)
      expect(response.status).toBe(400)
      expect(await response.json()).toMatchObject({ error: 'invalid_route', field })
    }
    expect((await post('{ not json')).status).toBe(400)
    expect((await fetch(`${base}/api/share-links`, {
      method: 'POST', headers: { 'Content-Type': 'text/plain', Origin: base }, body: JSON.stringify({ route }),
    })).status).toBe(415)
  })

  it('allows this site and the app localhost origin, and refuses third-party origins', async () => {
    const preflight = (origin: string) => fetch(`${base}/api/share-links`, {
      method: 'OPTIONS',
      headers: { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' },
    })

    const sameSite = await preflight(base)
    expect(sameSite.status).toBe(204)
    expect(sameSite.headers.get('access-control-allow-origin')).toBe(base)
    expect(sameSite.headers.get('access-control-allow-methods')).toContain('POST')

    const appPage = await preflight('http://localhost:23456')
    expect(appPage.status).toBe(204)
    expect(appPage.headers.get('access-control-allow-origin')).toBe('http://localhost:23456')
    expect((await post({ route }, 'http://localhost:23456')).status).toBe(200)

    const foreign = await preflight('https://evil.example')
    expect(foreign.status).toBe(403)
    expect(foreign.headers.get('access-control-allow-origin')).toBeNull()
    expect((await post({ route }, 'https://evil.example')).status).toBe(403)
    expect((await post({ route }, 'null')).status).toBe(403)
  })

  it('throttles one client instead of letting it fill the store', async () => {
    for (let index = 0; index < PER_WINDOW; index += 1) {
      expect((await post({ route: `/play/j2me/${index}.jar?src=jar` })).status).toBe(200)
    }
    const limited = await post({ route: '/play/j2me/limited.jar?src=jar' })
    expect(limited.status).toBe(429)
    expect(await limited.json()).toEqual({ error: 'too_many_requests' })
  })

  it('answers a known route without spending the write budget', async () => {
    const first = await (await post({ route })).json() as { code: string }
    for (let index = 0; index < PER_WINDOW - 1; index += 1) {
      expect((await post({ route: `/play/j2me/budget-${index}.jar?src=jar` })).status).toBe(200)
    }
    const again = await post({ route })
    expect(again.status).toBe(200)
    expect((await again.json() as { code: string }).code).toBe(first.code)
    const limited = await post({ route: '/play/j2me/limited-after-budget.jar?src=jar' })
    expect(limited.status).toBe(429)
  })
})
