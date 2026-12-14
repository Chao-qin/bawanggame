import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { once } from 'node:events'
import { createServer, type Server } from 'node:http'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AppModule } from '../src/app.module.js'

// Every route answered by the module that owns it, with the static catch-all registered after all of them.
describe('module routes', () => {
  let app: Awaited<ReturnType<typeof NestFactory.create>>
  let upstream: Server
  let upstreamBase: string
  let base: string
  const upstreamPaths: string[] = []
  const savedEnv = {
    java: process.env['52JAVA_BASE_URL'],
    flash: process.env.FLASH_HOMES_BASE_URL,
    site: process.env.SITE_URL,
    render: process.env.RENDER_EXTERNAL_URL,
  }

  beforeAll(async () => {
    delete process.env.SITE_URL
    delete process.env.RENDER_EXTERNAL_URL
    upstream = createServer((req, res) => {
      upstreamPaths.push(req.url ?? '')
      if (req.url === '/game.php?id=12') {
        res.writeHead(200).end('<div class="shots"><img src="http://images.7723.cn/first.jpg"><img src="/second.jpg"></div>')
        return
      }
      res.writeHead(500).end()
    })
    upstream.listen(0, '127.0.0.1')
    await once(upstream, 'listening')
    const address = upstream.address()
    if (!address || typeof address === 'string') throw new Error('expected upstream TCP listener')
    upstreamBase = `http://127.0.0.1:${address.port}`
    process.env['52JAVA_BASE_URL'] = upstreamBase
    process.env.FLASH_HOMES_BASE_URL = upstreamBase
    app = await NestFactory.create(AppModule, { logger: false, bodyParser: false })
    await app.listen(0, '127.0.0.1')
    const listener = app.getHttpServer().address()
    if (!listener || typeof listener === 'string') throw new Error('expected app TCP listener')
    base = `http://127.0.0.1:${listener.port}`
  })

  afterAll(async () => {
    await app?.close()
    await new Promise<void>(resolve => upstream.close(() => resolve()))
    for (const [key, value] of [
      ['52JAVA_BASE_URL', savedEnv.java],
      ['FLASH_HOMES_BASE_URL', savedEnv.flash],
      ['SITE_URL', savedEnv.site],
      ['RENDER_EXTERNAL_URL', savedEnv.render],
    ] as const) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })

  it('routes Java catalog and download requests to the Java module', async () => {
    const catalog = await fetch(`${base}/__52java/catalog?page=1`)
    expect(catalog.status).toBe(502)
    expect(await catalog.json()).toEqual({ error: 'catalog_unavailable', siteUrl: upstreamBase })
    expect(upstreamPaths.some(path => path.startsWith('/index.php'))).toBe(true)

    const missing = await fetch(`${base}/__52java/download`)
    expect(missing.status).toBe(400)
    expect(await missing.json()).toEqual({ error: 'missing_id' })
    const invalid = await fetch(`${base}/__52java/download?id=abc`)
    expect(invalid.status).toBe(400)
    expect(await invalid.json()).toEqual({ error: 'invalid_game_id' })
  })

  it('answers preflight for any /__52java/ path and leaves unknown GETs to the asset fallback', async () => {
    const preflight = await fetch(`${base}/__52java/unknown`, { method: 'OPTIONS' })
    expect(preflight.status).toBe(204)
    expect(preflight.headers.get('access-control-allow-headers')).toBe('Content-Type, Range, If-Range')
    const flashPreflight = await fetch(`${base}/__flash/unknown`, { method: 'OPTIONS' })
    expect(flashPreflight.status).toBe(204)
    expect(flashPreflight.headers.get('access-control-allow-headers')).toContain('Range')
    const unknown = await fetch(`${base}/__52java/unknown`)
    expect(unknown.status).toBe(404)
    expect(await unknown.text()).toBe('Not found')
  })

  it('returns optional artwork separately from the catalog and reuses a screenshot lookup', async () => {
    const path = `${base}/__52java/screenshot`
    const response = await fetch(path + '?id=12')
    expect(response.status).toBe(200)
    expect(response.headers.get('access-control-allow-origin')).toBe('*')
    expect(await response.json()).toEqual({ iconUrl: 'https://images.7723.cn/first.jpg' })
    expect(await (await fetch(path + '?id=12')).json()).toEqual({ iconUrl: 'https://images.7723.cn/first.jpg' })
    expect(upstreamPaths.filter(path => path === '/game.php?id=12')).toHaveLength(1)
    expect(await (await fetch(path + '?id=13')).json()).toEqual({ iconUrl: null })
    expect((await fetch(path + '?id=bad')).status).toBe(400)
  })

  it('routes Flash catalog and detail requests and upper-cases the game code', async () => {
    const catalog = await fetch(`${base}/__flash/catalog?query=abc`)
    expect(catalog.status).toBe(502)
    expect(await catalog.json()).toEqual({ error: 'flash_catalog_unavailable' })

    const detail = await fetch(`${base}/__flash/detail/abc-1`)
    expect(detail.status).toBe(502)
    expect(await detail.json()).toEqual({ error: 'catalog HTTP 500' })
    expect(upstreamPaths).toContain('/flash/ABC-1')

    const download = await fetch(`${base}/__flash/download/abc-2`)
    expect(download.status).toBe(502)
    expect(upstreamPaths).toContain('/flash/ABC-2')

    const badCode = await fetch(`${base}/__flash/detail/a_b`)
    expect(badCode.status).toBe(404)
    expect(await badCode.text()).toBe('Not found')
  })

  it('serves the local JAR list and rejects icon paths outside the JAR directory', async () => {
    const jars = await fetch(`${base}/__jars`)
    expect(jars.status).toBe(200)
    expect(jars.headers.get('content-type')).toBe('application/json; charset=utf-8')
    expect(Array.isArray(await jars.json())).toBe(true)
    expect((await fetch(`${base}/__icon?jar=../../package.json`)).status).toBe(404)
  })

  it('keeps /collect ahead of the asset fallback and serves the web shell at /', async () => {
    const collect = await fetch(`${base}/collect`, { method: 'OPTIONS' })
    expect(collect.status).toBe(204)
    expect(collect.headers.get('access-control-allow-methods')).toBe('POST, OPTIONS')

    const shell = await fetch(`${base}/`)
    expect(shell.status).toBe(200)
    expect(shell.headers.get('content-type')).toBe('text/html; charset=utf-8')
    const html = await shell.text()
    expect(html).toContain('<link rel="canonical" href="/" />')
    expect(html).toContain('property="og:title"')
    expect(html).toContain('application/ld+json')
    expect((await fetch(`${base}/%2E%2E%2Fpackage.json`)).status).toBe(404)
  })

  it('serves robots.txt and sitemap.xml for the request origin', async () => {
    const robots = await fetch(`${base}/robots.txt`)
    expect(robots.status).toBe(200)
    expect(robots.headers.get('content-type')).toBe('text/plain; charset=utf-8')
    const robotsText = await robots.text()
    expect(robotsText).toContain('User-agent: *')
    expect(robotsText).toContain(`Sitemap: ${base}/sitemap.xml`)
    expect(robotsText).toContain('Disallow: /api/')

    const sitemap = await fetch(`${base}/sitemap.xml`)
    expect(sitemap.status).toBe(200)
    expect(sitemap.headers.get('content-type')).toBe('application/xml; charset=utf-8')
    const xml = await sitemap.text()
    expect(xml).toContain(`<loc>${base}/</loc>`)
    expect(xml).not.toContain('#/')

    const head = await fetch(`${base}/robots.txt`, { method: 'HEAD' })
    expect(head.status).toBe(200)
    expect(await head.text()).toBe('')
  })

  it('serves Android App Links verification for the release certificate', async () => {
    const response = await fetch(`${base}/.well-known/assetlinks.json`)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8')
    const links = await response.json()
    expect(links).toEqual([{
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: 'com.xiaochao.bawang',
        sha256_cert_fingerprints: ['28:D1:E1:20:E9:AA:A4:A4:A6:45:45:E4:30:07:58:A4:9A:A8:78:66:08:17:AA:62:A7:DF:64:1B:06:AF:17:3F'],
      },
    }])
    expect((await fetch(`${base}/.well-known/assetlinks.json`, { method: 'HEAD' })).status).toBe(200)
    expect((await fetch(`${base}/.well-known/assetlinks.json`, { method: 'POST' })).status).toBe(405)
  })

  it('uses SITE_URL ahead of the request origin and rejects non-read methods', async () => {
    process.env.SITE_URL = 'https://games.example/base'
    try {
      expect(await (await fetch(`${base}/robots.txt`)).text()).toContain('Sitemap: https://games.example/sitemap.xml')
      expect(await (await fetch(`${base}/sitemap.xml`)).text()).toContain('<loc>https://games.example/</loc>')
      expect((await fetch(`${base}/robots.txt`, { method: 'POST' })).status).toBe(405)
    } finally {
      delete process.env.SITE_URL
    }
  })

  it('ignores a SITE_URL that is not http or https', async () => {
    process.env.SITE_URL = 'ftp://games.example'
    try {
      expect(await (await fetch(`${base}/sitemap.xml`)).text()).toContain(`<loc>${base}/</loc>`)
    } finally {
      delete process.env.SITE_URL
    }
  })

  it('falls back to RENDER_EXTERNAL_URL when SITE_URL is unset', async () => {
    process.env.RENDER_EXTERNAL_URL = 'https://render.example/app'
    try {
      expect(await (await fetch(`${base}/sitemap.xml`)).text()).toContain('<loc>https://render.example/</loc>')
    } finally {
      delete process.env.RENDER_EXTERNAL_URL
    }
  })
})
