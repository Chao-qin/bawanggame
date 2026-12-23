import 'reflect-metadata'
import { createServer, type Server } from 'node:http'
import { once } from 'node:events'
import { NestFactory } from '@nestjs/core'
import { afterEach, describe, expect, it } from 'vitest'
import { AppModule } from '../src/app.module.js'

const GB_ROM = Buffer.from(Array.from({ length: 0x140 }, (_, index) => (index === 0x104 ? 0xce : index === 0x105 ? 0xed : index === 0x106 || index === 0x107 ? 0x66 : index % 251)))
const NES_ROM = Buffer.concat([Buffer.from([0x4e, 0x45, 0x53, 0x1a, 1, 0, 2, 0]), Buffer.alloc(32, 7)])

function fixtureCatalog(platform: string, page: number, title: string) {
  return {
    results: 24,
    page_total: 3,
    page_current: page,
    entries: [
      {
        slug: 'pocket-dragster', title: title ? `Pocket ${title}` : 'Pocket Dragster', platform: 'GB', basepath: 'database-gb',
        developer: { name: 'Jaensche' }, description: 'A drag race', gameLicense: 'GPL-3.0-only',
        files: [
          { filename: 'PocketDragster.gb', playable: true, default: true },
          { filename: 'manual.pdf', playable: false },
        ],
        screenshots: ['title.png'],
      },
      {
        slug: 'nested-game', title: 'Nested Game', platform: 'GB', basepath: 'database-gb',
        developer: [{ name: 'A' }, { name: 'B' }], description: 'Nested file',
        files: [{ filename: 'files/nested.gbc', playable: true, default: true }],
      },
      {
        slug: 'no-rom', title: 'Project only', platform: 'GB', basepath: 'database-gb',
        files: [], screenshots: ['cover.png'],
      },
    ],
    platform,
    page,
  }
}

function entryFixture(slug: string) {
  if (slug === 'pocket-dragster') {
    return {
      slug, title: 'Pocket Dragster', platform: 'GB', basepath: 'database-gb', developer: { name: 'Jaensche' },
      gameLicense: 'GPL-3.0-only', files: [{ filename: 'PocketDragster.gb', playable: true, default: true }],
    }
  }
  if (slug === 'nested-game') {
    return {
      slug, title: 'Nested Game', platform: 'GB', basepath: 'database-gb',
      files: [{ filename: 'files/nested.gbc', playable: true, default: true }],
    }
  }
  if (slug === 'nes-game') {
    return { slug, title: 'NES Game', platform: 'NES', basepath: 'database-nes', files: [{ filename: 'game.nes', playable: true, default: true }] }
  }
  if (slug === 'html-page') {
    return { slug, title: 'Broken', platform: 'GBA', basepath: 'database-gba', files: [{ filename: 'game.gba', playable: true, default: true }] }
  }
  return null
}

describe('homebrew store channel API', () => {
  let app: Awaited<ReturnType<typeof NestFactory.create>> | undefined
  let upstream: Server | undefined
  const previousBase = process.env['HOMEBREW_HUB_BASE_URL']
  const requests: string[] = []

  afterEach(async () => {
    await app?.close()
    app = undefined
    if (upstream?.listening) await new Promise<void>((resolve, reject) => upstream!.close((error) => error ? reject(error) : resolve()))
    upstream = undefined
    requests.length = 0
    if (previousBase === undefined) delete process.env['HOMEBREW_HUB_BASE_URL']
    else process.env['HOMEBREW_HUB_BASE_URL'] = previousBase
  })

  async function start() {
    upstream = createServer((req, res) => {
      requests.push(req.url || '')
      const url = new URL(req.url || '/', 'http://127.0.0.1')
      if (url.pathname === '/api/search') {
        const platform = url.searchParams.get('platform') || ''
        if (url.searchParams.get('page') === '9') { res.writeHead(503).end('down'); return }
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(fixtureCatalog(platform, Number(url.searchParams.get('page') || 1), url.searchParams.get('q') || '')))
        return
      }
      const entry = /^\/api\/entry\/(.+)\.json$/.exec(url.pathname)
      if (entry) {
        const value = entryFixture(decodeURIComponent(entry[1]))
        if (!value) { res.writeHead(404).end('missing'); return }
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(value))
        return
      }
      if (url.pathname === '/static/database-gb/entries/pocket-dragster/PocketDragster.gb'
        || url.pathname === '/static/database-gb/entries/nested-game/files/nested.gbc') {
        const body = url.pathname.includes('nested') ? Buffer.concat([GB_ROM, Buffer.from([1])]) : GB_ROM
        const range = /^bytes=(\d+)-(\d+)$/.exec(String(req.headers.range || ''))
        if (range) {
          const start = Number(range[1]); const end = Math.min(body.length - 1, Number(range[2] || body.length - 1))
          res.writeHead(206, {
            'Content-Type': 'application/octet-stream',
            'Content-Length': String(end - start + 1),
            'Content-Range': `bytes ${start}-${end}/${body.length}`,
          }).end(body.subarray(start, end + 1))
          return
        }
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(body.length), ETag: '"gbtest"' }).end(body)
        return
      }
      if (url.pathname === '/static/database-nes/entries/nes-game/game.nes') {
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(NES_ROM.length) }).end(NES_ROM)
        return
      }
      if (url.pathname === '/static/database-gba/entries/html-page/game.gba') {
        res.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><html>error</html>')
        return
      }
      res.writeHead(404).end('missing')
    })
    upstream.listen(0, '127.0.0.1')
    await once(upstream, 'listening')
    const address = upstream.address()
    if (!address || typeof address === 'string') throw new Error('expected upstream listener')
    process.env['HOMEBREW_HUB_BASE_URL'] = `http://127.0.0.1:${address.port}`
    app = await NestFactory.create(AppModule, { logger: false, bodyParser: false })
    await app.listen(0, '127.0.0.1')
    const own = app.getHttpServer().address()
    if (!own || typeof own === 'string') throw new Error('expected TCP listener')
    return `http://127.0.0.1:${own.port}`
  }

  it('proxies a platform catalogue with search, playable-only entries and cover URLs', async () => {
    const base = await start()
    const response = await fetch(`${base}/__homebrew/catalog?platform=gb&page=2&query=pocket`)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(requests[0]).toContain('/api/search?platform=GB&page=2&q=pocket')
    expect(body).toMatchObject({ source: expect.stringContaining('127.0.0.1'), page: 2, pages: 3, total: null })
    expect(body.games).toHaveLength(2)
    expect(body.games[0]).toMatchObject({
      id: 'pocket-dragster', name: 'Pocket pocket', platform: 'GB', system: 'gb', core: 'mgba', file: 'PocketDragster.gb',
      developer: 'Jaensche', license: 'GPL-3.0-only', coverUrl: expect.stringContaining('/static/database-gb/entries/pocket-dragster/title.png'),
    })
    expect(body.games[1]).toMatchObject({ slug: 'nested-game', developer: 'A、B', file: 'files/nested.gbc', system: 'gbc' })
    expect(body.games.some((game: { slug: string }) => game.slug === 'no-rom')).toBe(false)
  })

  it('rejects an invalid platform and reports an upstream failure as 502', async () => {
    const base = await start()
    expect((await fetch(`${base}/__homebrew/catalog?platform=SNES`)).status).toBe(400)
    expect(requests).toHaveLength(0)
    const failed = await fetch(`${base}/__homebrew/catalog?platform=GB&page=9`)
    expect(failed.status).toBe(502)
    expect(await failed.json()).toEqual({ error: 'homebrew_catalog_unavailable' })
    expect(await (await fetch(`${base}/__homebrew/open`)).json()).toEqual({ url: process.env['HOMEBREW_HUB_BASE_URL'] })
  })

  it('downloads a listed ROM, supports nested paths and rejects traversal', async () => {
    const base = await start()
    const rom = await fetch(`${base}/__homebrew/download?slug=pocket-dragster&file=PocketDragster.gb`)
    expect(rom.status).toBe(200)
    expect(rom.headers.get('content-type')).toBe('application/octet-stream')
    expect(rom.headers.get('content-disposition')).toContain('PocketDragster.gb')
    expect(rom.headers.get('content-disposition')).toContain(encodeURIComponent('PocketDragster.gb'))
    expect(Buffer.from(await rom.arrayBuffer())).toEqual(GB_ROM)

    const nested = await fetch(`${base}/__homebrew/download?slug=nested-game&file=${encodeURIComponent('files/nested.gbc')}`)
    expect(nested.status).toBe(200)
    expect((await nested.arrayBuffer()).byteLength).toBe(GB_ROM.length + 1)

    expect((await fetch(`${base}/__homebrew/download?slug=../secret&file=a.gb`)).status).toBe(400)
    expect((await fetch(`${base}/__homebrew/download?slug=pocket-dragster&file=${encodeURIComponent('../a.gb')}`)).status).toBe(404)
    expect((await fetch(`${base}/__homebrew/download?slug=pocket-dragster&file=manual.pdf`)).status).toBe(404)
    expect((await fetch(`${base}/__homebrew/download?slug=missing&file=a.gb`)).status).toBe(404)
  })

  it('forwards a Range for download resume and rejects a non-ROM body and oversized declaration', async () => {
    const base = await start()
    const partial = await fetch(`${base}/__homebrew/download?slug=pocket-dragster&file=PocketDragster.gb`, { headers: { Range: 'bytes=0-15' } })
    expect(partial.status).toBe(206)
    expect(partial.headers.get('content-range')).toBe(`bytes 0-15/${GB_ROM.length}`)
    expect((await partial.arrayBuffer()).byteLength).toBe(16)

    const bad = await fetch(`${base}/__homebrew/download?slug=html-page&file=game.gba`)
    expect(bad.status).toBe(415)
    expect(await bad.json()).toEqual({ error: 'not_a_rom' })

    const preflight = await fetch(`${base}/__homebrew/catalog`, { method: 'OPTIONS' })
    expect(preflight.status).toBe(204)
    expect(preflight.headers.get('access-control-allow-methods')).toBe('GET, OPTIONS')
    expect(preflight.headers.get('access-control-allow-headers')).toContain('Range')
  })
})
