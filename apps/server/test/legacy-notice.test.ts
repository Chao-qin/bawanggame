import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { request as httpRequest } from 'node:http'
import type { IncomingMessage } from 'node:http'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AppModule } from '../src/app.module.js'
import { requestUrl } from '../src/common/http-response.js'
import { configuredOrigin } from '../src/common/site-origin.js'
import { isLegacyHost, isMigrationTarget, legacyHosts, migrationNoticeHtml, redirectSeconds } from '../src/legacy/legacy-notice.js'

describe('legacy host list', () => {
  it('ignores ports, case, blanks and duplicates', () => {
    const hosts = legacyHosts({ LEGACY_HOSTS: ' Old.Example:8443 , ,old.example,,[::1]:8080 ' } as NodeJS.ProcessEnv)
    expect([...hosts]).toEqual(['old.example', '[::1]'])
    expect(isLegacyHost('OLD.example', hosts)).toBe(true)
    expect(isLegacyHost('old.example:1234', hosts)).toBe(true)
    // nginx 1.22 (the Docker image) strips a non-numeric port from $host before matching, so Node must too.
    expect(isLegacyHost('old.example:abc', hosts)).toBe(true)
    expect(isLegacyHost('new.example', hosts)).toBe(false)
    expect(isLegacyHost(undefined, hosts)).toBe(false)
  })

  // start.sh generates the nginx map from this list and drops an entry it cannot render as a bare host; matching such
  // an entry here would make Docker and a bare Node run disagree about the same configuration.
  it('drops what nginx cannot render instead of matching it', () => {
    const hosts = legacyHosts({ LEGACY_HOSTS: 'my_host.example,bad host,[hello],[fe80::1%eth0],old.example:abc,ok.example.' } as NodeJS.ProcessEnv)
    expect([...hosts]).toEqual(['ok.example'])
    expect(isLegacyHost('my_host.example', hosts)).toBe(false)
    expect(isLegacyHost('[hello]', hosts)).toBe(false)
  })

  // nginx $host strips from the first colon and removes a trailing dot, so request hosts are normalized more broadly
  // than configured values (which start.sh must be able to render into the map).
  it('normalizes request hosts the way nginx does', () => {
    const hosts = legacyHosts({ LEGACY_HOSTS: 'old.example,[::1]' } as NodeJS.ProcessEnv)
    for (const host of ['old.example:abc', 'old.example:abc:def', 'OLD.EXAMPLE.:8443', 'old.example.']) {
      expect(isLegacyHost(host, hosts), host).toBe(true)
    }
    expect(isLegacyHost('[::1].', hosts)).toBe(true)
    expect(isLegacyHost('[::1]:abc', hosts)).toBe(true)
  })

  it('accepts values with Windows line endings', () => {
    const hosts = legacyHosts({ LEGACY_HOSTS: 'a.example\r\nb.example\r\n' } as NodeJS.ProcessEnv)
    expect([...hosts]).toEqual(['a.example', 'b.example'])
  })

  // nginx normalizes $host to lowercase, without the port and without one trailing dot.
  it('matches the host forms nginx normalizes', () => {
    const hosts = legacyHosts({ LEGACY_HOSTS: 'old.example' } as NodeJS.ProcessEnv)
    expect(isLegacyHost('old.example.', hosts)).toBe(true)
    expect(isLegacyHost('OLD.EXAMPLE.:8443', hosts)).toBe(true)
  })

  it('clamps the countdown to a sane range', () => {
    expect(redirectSeconds({} as NodeJS.ProcessEnv)).toBe(5)
    expect(redirectSeconds({ LEGACY_REDIRECT_SECONDS: '10' } as NodeJS.ProcessEnv)).toBe(10)
    expect(redirectSeconds({ LEGACY_REDIRECT_SECONDS: '0' } as NodeJS.ProcessEnv)).toBe(1)
    expect(redirectSeconds({ LEGACY_REDIRECT_SECONDS: '600' } as NodeJS.ProcessEnv)).toBe(30)
    expect(redirectSeconds({ LEGACY_REDIRECT_SECONDS: 'soon' } as NodeJS.ProcessEnv)).toBe(5)
  })
})

describe('public origin', () => {
  it('prefers a valid SITE_URL and falls back to the platform origin', () => {
    expect(configuredOrigin({ SITE_URL: 'https://new.example/path' } as NodeJS.ProcessEnv)).toBe('https://new.example')
    expect(configuredOrigin({
      SITE_URL: 'ftp://new.example',
      RENDER_EXTERNAL_URL: 'https://service.onrender.com',
    } as NodeJS.ProcessEnv)).toBe('https://service.onrender.com')
    expect(configuredOrigin({ RENDER_EXTERNAL_URL: 'not a url' } as NodeJS.ProcessEnv)).toBeNull()
    expect(configuredOrigin({} as NodeJS.ProcessEnv)).toBeNull()
  })
})

describe('migration target', () => {
  it('detects a target that is the same host as the retired domain', () => {
    expect(isMigrationTarget('old.example:8443', 'https://old.example')).toBe(true)
    expect(isMigrationTarget('OLD.example.', 'https://old.example/')).toBe(true)
    expect(isMigrationTarget('new.example', 'https://old.example')).toBe(false)
    expect(isMigrationTarget(undefined, 'https://old.example')).toBe(false)
  })
})

describe('request url', () => {
  it('does not throw on a Host nginx let through', () => {
    const url = requestUrl({ url: '/?a=1', headers: { host: 'old.example:abc' } } as unknown as IncomingMessage)
    expect(url.pathname).toBe('/')
    expect(url.searchParams.get('a')).toBe('1')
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
    render: process.env.RENDER_EXTERNAL_URL,
  }

  beforeAll(async () => {
    delete process.env.RENDER_EXTERNAL_URL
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
      ['RENDER_EXTERNAL_URL', saved.render],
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
    // The redirect must not drop what the visitor arrived with (acceptance: query string and hash are kept).
    expect(response.body).toContain('window.location.search')
    expect(response.body).toContain('window.location.hash')
  })

  it('answers a malformed port with the notice instead of a 500', async () => {
    const response = await call('/', 'old.example:abc')
    expect(response.status).toBe(200)
    expect(response.body).toContain('本站已迁移到新域名')
  })

  it('answers HEAD without a body', async () => {
    const response = await call('/', 'old.example', 'HEAD')
    expect(response.status).toBe(200)
    expect(Number(response.headers['content-length'])).toBeGreaterThan(0)
    expect(response.body).toBe('')
  })

  it('treats every spelling of the document as the document', async () => {
    for (const path of ['/index.html', '/%2Findex.html', '/index%2Ehtml']) {
      const response = await call(path, 'old.example')
      expect(response.status, path).toBe(200)
      expect(response.headers['cache-control'], path).toBe('no-store')
      expect(response.body, path).toContain('本站已迁移到新域名')
    }
  })

  it('keeps the new domain on the app', async () => {
    const response = await call('/', 'new.example')
    expect(response.status).toBe(200)
    expect(String(response.headers['content-type'])).toContain('text/html')
    expect(response.headers['cache-control']).not.toBe('no-store')
    expect(response.body).not.toContain('本站已迁移到新域名')
    // The app shell, not a notice: it loads the hashed bundles.
    expect(response.body).toContain('/assets/')
  })

  it('keeps other routes on the retired domain working', async () => {
    const sitemap = await call('/sitemap.xml', 'old.example')
    expect(sitemap.status).toBe(200)
    expect(sitemap.body).toContain('<loc>https://new.example/</loc>')

    const asset = await call('/robots.txt', 'old.example')
    expect(asset.status).toBe(200)
    expect(asset.body).not.toContain('本站已迁移到新域名')

    const missing = await call('/no-such-page', 'old.example')
    expect(missing.status).toBe(404)
    expect(missing.body).not.toContain('本站已迁移到新域名')
  })

  it('serves the app when SITE_URL points back at the retired host', async () => {
    process.env.SITE_URL = 'https://old.example'
    try {
      const response = await call('/', 'old.example')
      expect(response.status).toBe(200)
      expect(response.body).not.toContain('本站已迁移到新域名')
    } finally {
      process.env.SITE_URL = 'https://new.example'
    }
  })

  it('serves the app when no public origin is configured', async () => {
    const savedSite = process.env.SITE_URL
    delete process.env.SITE_URL
    const response = await call('/', 'old.example')
    expect(response.status).toBe(200)
    expect(response.body).not.toContain('本站已迁移到新域名')
    process.env.SITE_URL = savedSite
  })

  it('serves the app again once the host list is emptied', async () => {
    process.env.LEGACY_HOSTS = ''
    const response = await call('/', 'old.example')
    expect(response.status).toBe(200)
    expect(response.body).not.toContain('本站已迁移到新域名')
    process.env.LEGACY_HOSTS = 'old.example:8443'
  })
})
