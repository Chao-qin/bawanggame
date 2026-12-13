import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { request as httpRequest } from 'node:http'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AppModule } from '../src/app.module.js'
import { isLegacyHost, legacyHosts, migrationNoticeHtml, redirectSeconds } from '../src/legacy/legacy-notice.js'

describe('legacy host list', () => {
  it('ignores ports, case, blanks and duplicates', () => {
    const hosts = legacyHosts({ LEGACY_HOSTS: ' Old.Example:8443 , ,old.example,,[::1]:8080 ' } as NodeJS.ProcessEnv)
    expect([...hosts]).toEqual(['old.example', '[::1]'])
    expect(isLegacyHost('OLD.example', hosts)).toBe(true)
    expect(isLegacyHost('old.example:1234', hosts)).toBe(true)
    expect(isLegacyHost('new.example', hosts)).toBe(false)
    expect(isLegacyHost(undefined, hosts)).toBe(false)
  })

  it('clamps the countdown to a sane range', () => {
    expect(redirectSeconds({} as NodeJS.ProcessEnv)).toBe(5)
    expect(redirectSeconds({ LEGACY_REDIRECT_SECONDS: '10' } as NodeJS.ProcessEnv)).toBe(10)
    expect(redirectSeconds({ LEGACY_REDIRECT_SECONDS: '0' } as NodeJS.ProcessEnv)).toBe(1)
    expect(redirectSeconds({ LEGACY_REDIRECT_SECONDS: '600' } as NodeJS.ProcessEnv)).toBe(30)
    expect(redirectSeconds({ LEGACY_REDIRECT_SECONDS: 'soon' } as NodeJS.ProcessEnv)).toBe(5)
  })
})

describe('migration notice document', () => {
  it('links to the target and keeps the countdown', () => {
    const html = migrationNoticeHtml({ target: 'https://new.example', seconds: 7 })
    expect(html).toContain('href="https://new.example/"')
    expect(html).toContain('var target = "https://new.example";')
    expect(html).toContain('var left = 7;')
    expect(html).toContain('content="noindex, nofollow"')
    expect(html).toContain('立即前往')
  })

  it('escapes the target instead of trusting it', () => {
    const html = migrationNoticeHtml({ target: 'https://new.example/"><script>alert(1)</script>', seconds: 3 })
    expect(html).not.toContain('<script>alert(1)')
    expect(html).toContain('&#60;script&#62;')
  })
})

// The notice is served by the asset catch-all, which is also the only implementation when Node runs without nginx.
describe('legacy host responses', () => {
  let app: Awaited<ReturnType<typeof NestFactory.create>>
  let port = 0
  const saved = {
    site: process.env.SITE_URL,
    legacy: process.env.LEGACY_HOSTS,
    seconds: process.env.LEGACY_REDIRECT_SECONDS,
  }

  beforeAll(async () => {
    process.env.SITE_URL = 'https://new.example'
    process.env.LEGACY_HOSTS = 'old.example:8443'
    process.env.LEGACY_REDIRECT_SECONDS = '3'
    app = await NestFactory.create(AppModule, { logger: false, bodyParser: false })
    await app.listen(0, '127.0.0.1')
    const address = app.getHttpServer().address()
    if (!address || typeof address === 'string') throw new Error('expected app TCP listener')
    port = address.port
  })

  afterAll(async () => {
    await app?.close()
    for (const [key, value] of [
      ['SITE_URL', saved.site],
      ['LEGACY_HOSTS', saved.legacy],
      ['LEGACY_REDIRECT_SECONDS', saved.seconds],
    ] as const) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })

  function call(path: string, host: string, method = 'GET') {
    return new Promise<{ status: number; headers: Record<string, unknown>; body: string }>((resolve, reject) => {
      const request = httpRequest({ host: '127.0.0.1', port, path, method, headers: { host } }, response => {
        let body = ''
        response.setEncoding('utf8')
        response.on('data', chunk => { body += chunk })
        response.on('end', () => resolve({ status: response.statusCode ?? 0, headers: response.headers, body }))
      })
      request.on('error', reject)
      request.end()
    })
  }

  it('shows the countdown on the retired domain', async () => {
    const response = await call('/', 'old.example:8443')
    expect(response.status).toBe(200)
    expect(String(response.headers['content-type'])).toContain('text/html')
    expect(response.headers['cache-control']).toBe('no-store')
    expect(String(response.headers['x-robots-tag'])).toBe('noindex')
    expect(response.body).toContain('本站已迁移到新域名')
    expect(response.body).toContain('href="https://new.example/"')
    expect(response.body).toContain('var left = 3;')
  })

  it('answers HEAD without a body', async () => {
    const response = await call('/', 'old.example', 'HEAD')
    expect(response.status).toBe(200)
    expect(Number(response.headers['content-length'])).toBeGreaterThan(0)
    expect(response.body).toBe('')
  })

  it('keeps the new domain on the app', async () => {
    const response = await call('/', 'new.example')
    expect(response.body).not.toContain('本站已迁移到新域名')
  })

  it('keeps other routes on the retired domain working', async () => {
    const sitemap = await call('/sitemap.xml', 'old.example')
    expect(sitemap.status).toBe(200)
    expect(sitemap.body).toContain('<loc>https://new.example/</loc>')

    const missing = await call('/no-such-page', 'old.example')
    expect(missing.body).not.toContain('本站已迁移到新域名')
  })

  it('serves the app again once the host list is emptied', async () => {
    process.env.LEGACY_HOSTS = ''
    const response = await call('/', 'old.example')
    expect(response.body).not.toContain('本站已迁移到新域名')
    process.env.LEGACY_HOSTS = 'old.example:8443'
  })
})
