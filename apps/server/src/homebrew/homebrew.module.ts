import { All, Controller, Inject, Injectable, Module, Options, Req, Res } from '@nestjs/common'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { requestUrl, sendJson } from '../common/http-response.js'
import {
  HOMEBREW_DEFAULT_BASE, HOMEBREW_MAX_BYTES, homebrewCatalogQuery, homebrewCatalogUrl, homebrewDownloadSpec,
  homebrewEntryUrl, parseHomebrewCatalog, parseHomebrewEntry, romHeaderSize, safeHomebrewSlug, validRomHeader,
  type HomebrewCatalogPage, type HomebrewCatalogQuery, type HomebrewDownloadSpec, type HomebrewEntry,
} from './homebrewCatalog.js'

const MAX_BYTES = Number(process.env['HOMEBREW_MAX_BYTES'] ?? HOMEBREW_MAX_BYTES)

function rangeHeaders(req: IncomingMessage) {
  const headers: Record<string, string> = {}
  if (req.headers.range) headers.Range = String(req.headers.range)
  if (req.headers['if-range']) headers['If-Range'] = String(req.headers['if-range'])
  return headers
}

@Injectable()
export class HomebrewService {
  readonly base = (process.env['HOMEBREW_HUB_BASE_URL'] ?? HOMEBREW_DEFAULT_BASE).replace(/\/+$/, '')
  private readonly maxBytes = MAX_BYTES
  private readonly cache = new Map<string, { expires: number; value: HomebrewCatalogPage }>()

  async catalog(query: HomebrewCatalogQuery, force = false): Promise<HomebrewCatalogPage> {
    const key = `${query.platform}:${query.page}:${query.query}`
    const cached = this.cache.get(key)
    if (!force && cached && cached.expires > Date.now()) return cached.value
    for (const [entryKey, entry] of this.cache) if (entry.expires <= Date.now()) this.cache.delete(entryKey)
    const response = await fetch(homebrewCatalogUrl(this.base, query), { redirect: 'error', signal: AbortSignal.timeout(15_000) })
    if (!response.ok) throw new Error(`catalog HTTP ${response.status}`)
    const value = parseHomebrewCatalog(await response.json(), query, this.base)
    this.cache.set(key, { expires: Date.now() + 60_000, value })
    return value
  }

  async entry(slug: string): Promise<HomebrewEntry | null> {
    const response = await fetch(homebrewEntryUrl(this.base, slug), { redirect: 'error', signal: AbortSignal.timeout(15_000) })
    if (response.status === 404) return null
    if (!response.ok) throw new Error(`entry HTTP ${response.status}`)
    return parseHomebrewEntry(await response.json(), slug, this.base)
  }

  private async stream(res: ServerResponse, response: Response, spec: HomebrewDownloadSpec) {
    if (response.status === 416) {
      res.writeHead(416, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges, ETag',
        'Accept-Ranges': 'bytes',
        ...(response.headers.get('content-range') ? { 'Content-Range': String(response.headers.get('content-range')) } : {}),
      }).end()
      return
    }
    if (!response.ok || !response.body) return sendJson(res, 502, { error: 'homebrew_download_unavailable' })
    const partial = response.status === 206
    const contentRange = response.headers.get('content-range') || ''
    const length = Number(response.headers.get('content-length') || 0)
    const total = partial ? Number(/\/(\d+)$/.exec(contentRange)?.[1] || 0) : length
    if (total > this.maxBytes || length > this.maxBytes) return sendJson(res, 413, { error: 'file_too_large' })

    const reader = response.body.getReader()
    const prefix: Uint8Array[] = []
    let prefixLength = 0
    // A full response is checked before any byte is sent: an HTML error page or a non-ROM with a .nes name never reaches
    // the library. A partial response starts mid-file, so it can only be bounded by its declared size.
    const needed = partial ? 0 : romHeaderSize(spec.system)
    while (needed && prefixLength < needed) {
      const part = await reader.read()
      if (part.done || !part.value) break
      prefix.push(part.value)
      prefixLength += part.value.byteLength
    }
    if (needed) {
      if (!validRomHeader(prefixLength ? Buffer.concat(prefix.map((part) => Buffer.from(part))) : new Uint8Array(), spec.system)) {
        await reader.cancel().catch(() => {})
        return sendJson(res, 415, { error: 'not_a_rom' })
      }
    }

    res.writeHead(partial ? 206 : 200, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges, ETag',
      'Content-Type': 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      ...(response.headers.get('etag') ? { ETag: String(response.headers.get('etag')) } : {}),
      ...(response.headers.get('last-modified') ? { 'Last-Modified': String(response.headers.get('last-modified')) } : {}),
      ...(contentRange ? { 'Content-Range': contentRange } : {}),
      ...(length ? { 'Content-Length': String(length) } : {}),
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(spec.basename)}`,
      'Cache-Control': 'no-store',
    })
    let received = 0
    const writeChunk = async (chunk: Uint8Array) => {
      received += chunk.byteLength
      if (received > this.maxBytes) {
        await reader.cancel().catch(() => {})
        res.destroy()
        return false
      }
      if (!res.write(Buffer.from(chunk))) await new Promise<void>((resolve) => res.once('drain', resolve))
      return true
    }
    for (const part of prefix) if (!(await writeChunk(part))) return
    while (true) {
      const part = await reader.read()
      if (part.done) break
      if (part.value && !(await writeChunk(part.value))) return
    }
    res.end()
  }

  async download(req: IncomingMessage, res: ServerResponse, slug: string, file: string) {
    const entry = await this.entry(slug)
    if (!entry) return sendJson(res, 404, { error: 'file_not_found' })
    const spec = homebrewDownloadSpec(entry, file)
    if (!spec || !spec.url) return sendJson(res, 404, { error: 'file_not_found' })
    const response = await fetch(spec.url, {
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
      headers: rangeHeaders(req),
    })
    await this.stream(res, response, spec)
  }
}

@Controller('__homebrew')
class HomebrewController {
  constructor(@Inject(HomebrewService) private readonly homebrew: HomebrewService) {}

  @Options('*')
  preflight(@Res() res: ServerResponse) {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Range, If-Range',
      'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges, ETag',
    })
    res.end()
  }

  @All('catalog')
  async catalog(@Req() req: IncomingMessage, @Res() res: ServerResponse) {
    const query = homebrewCatalogQuery(requestUrl(req).searchParams)
    if (!query) return sendJson(res, 400, { error: 'invalid_platform' })
    try {
      const params = requestUrl(req).searchParams
      sendJson(res, 200, await this.homebrew.catalog(query, params.get('refresh') === '1'))
    } catch (error) {
      sendJson(res, 502, { error: 'homebrew_catalog_unavailable' }, error)
    }
  }

  @All('download')
  async download(@Req() req: IncomingMessage, @Res() res: ServerResponse) {
    const params = requestUrl(req).searchParams
    const slug = safeHomebrewSlug(params.get('slug'))
    if (!slug) return sendJson(res, 400, { error: 'invalid_slug' })
    const file = params.get('file') || ''
    if (!file) return sendJson(res, 400, { error: 'invalid_file' })
    try {
      await this.homebrew.download(req, res, slug, file)
    } catch (error) {
      if (!res.headersSent) sendJson(res, 502, { error: 'homebrew_download_unavailable' }, error)
      else res.destroy()
    }
  }

  @All('open')
  open(@Res() res: ServerResponse) {
    sendJson(res, 200, { url: this.homebrew.base })
  }
}

@Module({ controllers: [HomebrewController], providers: [HomebrewService] })
export class HomebrewModule {}
