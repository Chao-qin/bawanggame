import { All, Controller, Inject, Injectable, Module, Options, Req, Res } from '@nestjs/common'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { requestUrl, sendJson } from '../common/http-response.js'
import { allowedStoreUrl, isZipHeader, JAVA_DEFAULT_BASE, parseStoreCatalog, parseStoreDetail, parseStoreScreenshot, storeCatalogQuery, storeCatalogUrl, storeDetailUrl, storeHosts, storeJarName, validStoreId, type StoreCatalog, type StoreCatalogQuery, type StoreGame } from './javaCatalog.js'

/** The client's Range (and If-Range) forwarded to the mirror, so a refresh can ask only for the missing bytes. */
function rangeHeaders(req: IncomingMessage) {
  const headers: Record<string, string> = {}
  if (req.headers.range) headers.Range = String(req.headers.range)
  if (req.headers['if-range']) headers['If-Range'] = String(req.headers['if-range'])
  return headers
}

@Injectable()
export class JavaService {
  readonly base = (process.env['52JAVA_BASE_URL'] ?? JAVA_DEFAULT_BASE).replace(/\/$/, '')
  private readonly hosts = storeHosts(this.base)
  private readonly maxBytes = Number(process.env['52JAVA_MAX_BYTES'] ?? 64 * 1024 * 1024)
  private readonly cache = new Map<string, { expires: number; value: StoreCatalog }>()
  private readonly screenshots = new Map<string, { expires: number; value: Promise<string | null> }>()

  async catalog(options: StoreCatalogQuery): Promise<StoreCatalog> {
    const key = `${options.page}:${options.query}:${options.category}`
    const cached = this.cache.get(key)
    if (!options.force && cached && cached.expires > Date.now()) return cached.value
    const response = await fetch(storeCatalogUrl(this.base, options), { signal: AbortSignal.timeout(10_000) })
    if (!response.ok) throw new Error(`catalog HTTP ${response.status}`)
    const value = parseStoreCatalog(await response.text(), options.page)
    this.cache.set(key, { expires: Date.now() + 60_000, value })
    return value
  }

  screenshot(id: string) {
    const cached = this.screenshots.get(id)
    if (cached && cached.expires > Date.now()) return cached.value
    if (this.screenshots.size >= 512 && !cached) this.screenshots.delete(this.screenshots.keys().next().value!)
    const url = storeDetailUrl(this.base, id)
    const entry = {
      expires: Date.now() + 60_000,
      value: this.fetchScreenshot(url).catch(() => null),
    }
    this.screenshots.set(id, entry)
    return entry.value
  }

  private async fetchScreenshot(url: URL) {
    const response = await fetch(url, { signal: AbortSignal.timeout(4000), redirect: 'error' })
    if (!response.ok) return null
    return parseStoreScreenshot(await response.text(), url)
  }

  async download(req: IncomingMessage, res: ServerResponse, id: string) {
    if (!validStoreId(id)) return sendJson(res, 400, { error: 'invalid_game_id' })
    try {
      const detailResponse = await fetch(storeDetailUrl(this.base, id), { signal: AbortSignal.timeout(10_000) })
      if (!detailResponse.ok) return sendJson(res, 502, { error: `game detail HTTP ${detailResponse.status}` })
      const detail = parseStoreDetail(await detailResponse.text(), id, this.base)
      if ('error' in detail) return sendJson(res, 404, { error: detail.error })
      const { game, downloadUrl } = detail
      const source = allowedStoreUrl(downloadUrl.toString(), this.hosts)
      // A resume asks upstream for the missing bytes; both mirrors answer 206, so no server-side copy is needed.
      const range = rangeHeaders(req)
      const response = await fetch(source, { signal: AbortSignal.timeout(30_000), redirect: 'manual', headers: range })
      if (response.status >= 300 && response.status < 400) {
        const redirect = response.headers.get('location')
        if (!redirect) return sendJson(res, 502, { error: 'invalid_download_redirect' })
        const target = allowedStoreUrl(new URL(redirect, source).toString(), this.hosts)
        const redirected = await fetch(target, { signal: AbortSignal.timeout(30_000), redirect: 'manual', headers: range })
        if (redirected.status >= 300 && redirected.status < 400) return sendJson(res, 502, { error: 'too_many_download_redirects' })
        return await this.stream(res, game, redirected)
      }
      return await this.stream(res, game, response)
    } catch (error) { return sendJson(res, 502, { error: String(error instanceof Error ? error.message : error) }, error) }
  }

  private async stream(res: ServerResponse, game: StoreGame, response: Response) {
    if (response.status === 416) {
      res.writeHead(416, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges, ETag',
        'Accept-Ranges': 'bytes',
        ...(response.headers.get('content-range') ? { 'Content-Range': String(response.headers.get('content-range')) } : {}),
      }).end()
      return
    }
    if (!response.ok || !response.body) return sendJson(res, 502, { error: `download HTTP ${response.status}` })
    const contentType = response.headers.get('content-type') || ''
    const partial = response.status === 206
    const contentRange = response.headers.get('content-range') || ''
    const length = Number(response.headers.get('content-length') || 0)
    const total = partial ? Number(/\/(\d+)$/.exec(contentRange)?.[1] || 0) : length
    if (total > this.maxBytes) return sendJson(res, 413, { error: 'jar_too_large' })
    const reader = response.body.getReader()
    // A partial body starts mid-ZIP; only a full download can be checked for the magic bytes.
    const prefix: Uint8Array[] = []
    if (!partial) {
      let prefixLength = 0
      while (prefixLength < 4) {
        const part = await reader.read()
        if (part.done || !part.value) return sendJson(res, 415, { error: `not_a_jar (${contentType})` })
        prefix.push(part.value)
        prefixLength += part.value.byteLength
      }
      if (!isZipHeader(Buffer.concat(prefix.map(part => Buffer.from(part))))) return sendJson(res, 415, { error: `not_a_jar (${contentType})` })
    }
    const encodedName = encodeURIComponent(storeJarName(game))
    res.writeHead(partial ? 206 : 200, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges, ETag',
      'Content-Type': 'application/java-archive',
      'Accept-Ranges': 'bytes',
      ...(response.headers.get('etag') ? { ETag: String(response.headers.get('etag')) } : {}),
      ...(response.headers.get('last-modified') ? { 'Last-Modified': String(response.headers.get('last-modified')) } : {}),
      ...(contentRange ? { 'Content-Range': contentRange } : {}),
      ...(length ? { 'Content-Length': String(length) } : {}),
      'Content-Disposition': `attachment; filename*=UTF-8''${encodedName}`,
      'Cache-Control': 'no-store',
    })
    let received = 0
    const writeChunk = async (chunk: Uint8Array) => {
      received += chunk.byteLength
      if (received > this.maxBytes) {
        await reader.cancel()
        res.destroy()
        return false
      }
      if (!res.write(Buffer.from(chunk))) await new Promise<void>(resolve => res.once('drain', resolve))
      return true
    }
    for (const part of prefix) if (!(await writeChunk(part))) return
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!(await writeChunk(value))) return
    }
    res.end()
  }
}

@Controller('__52java')
class JavaController {
  constructor(@Inject(JavaService) private readonly java: JavaService) {}

  // Registered first so it answers preflight for every /__52java/ path, including the routes below.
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
    try {
      const catalog = await this.java.catalog(storeCatalogQuery(requestUrl(req).searchParams))
      sendJson(res, 200, { source: this.java.base, siteUrl: this.java.base, ...catalog })
    } catch (error) {
      sendJson(res, 502, { error: 'catalog_unavailable', siteUrl: this.java.base }, error)
    }
  }

  @All('download')
  async download(@Req() req: IncomingMessage, @Res() res: ServerResponse) {
    const id = requestUrl(req).searchParams.get('id')
    if (!id) return sendJson(res, 400, { error: 'missing_id' })
    await this.java.download(req, res, id)
  }

  @All('screenshot')
  async screenshot(@Req() req: IncomingMessage, @Res() res: ServerResponse) {
    const id = requestUrl(req).searchParams.get('id')
    if (!validStoreId(id)) return sendJson(res, 400, { error: 'invalid_game_id' })
    sendJson(res, 200, { iconUrl: await this.java.screenshot(id) })
  }

  @All('open')
  open(@Res() res: ServerResponse) {
    sendJson(res, 200, { url: this.java.base })
  }
}

@Module({ controllers: [JavaController], providers: [JavaService], exports: [JavaService] })
export class JavaModule {}
