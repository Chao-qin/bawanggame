import { All, Controller, HttpException, Inject, Module, Param, Req, Res } from '@nestjs/common'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { resolve } from 'node:path'
import { clientAddress, isLoopbackPeer } from '../common/http-response.js'
import { configuredOrigin, requestOrigin, shortOrigin } from '../common/site-origin.js'
import { readBody } from '../reporting/reporting.module.js'
import { normalizeShareRoute, ShareRouteError } from './share-route.js'
import { ShareLinkStore } from './share-store.js'

const sharesDirectory = () => resolve(process.env.SHARE_DIR || '.data/share-links')
const WINDOW_MS = 60_000
// Opening a game menu prepares a link for a game the player may share, so this budget covers browsing a few pages, not
// just taps on 「复制链接」. A request for a route that already has a code is answered before this check and is free.
export const PER_WINDOW = 60

/** A small in-memory throttle. Short links are public and persistent, so an open write endpoint needs a ceiling. */
export class ShareLimit {
  private readonly hits = new Map<string, number[]>()

  allow(key: string, now = Date.now()): boolean {
    const recent = (this.hits.get(key) ?? []).filter((time) => now - time < WINDOW_MS)
    if (recent.length >= PER_WINDOW) {
      this.hits.set(key, recent)
      return false
    }
    recent.push(now)
    this.hits.set(key, recent)
    // Tracking every address ever seen would itself be a leak; stale keys are dropped when the table grows.
    if (this.hits.size > 5000) {
      for (const [address, times] of this.hits) {
        if (!times.some((time) => now - time < WINDOW_MS)) this.hits.delete(address)
      }
    }
    return true
  }
}

/**
 * The rate-limit key. Behind Cloudflare the loopback nginx sees one edge address for many visitors, so the address
 * Cloudflare vouches for is used only when the request really came through that loopback proxy.
 */
export function shareAddress(req: IncomingMessage) {
  if (isLoopbackPeer(req)) {
    const forwarded = req.headers['cf-connecting-ip']
    if (typeof forwarded === 'string' && forwarded.trim()) return forwarded.trim()
  }
  return clientAddress(req)
}

function corsHeaders(origin: string | undefined) {
  if (!origin) return {}
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  }
}

/**
 * The page may be served from this site, or from the APK's own localhost server. Any other origin is refused: the
 * endpoint has no credentials, but it should not become a general-purpose link shortener for third-party sites.
 */
function originAllowed(req: IncomingMessage, origin: string | undefined) {
  if (!origin) return true
  let url: URL
  try { url = new URL(origin) } catch { return false }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
  if (url.host === String(req.headers.host ?? '')) return true
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/i.test(url.hostname)) return true
  const configured = configuredOrigin()
  return Boolean(configured && url.origin === configured)
}

function send(req: IncomingMessage, res: ServerResponse, status: number, body: unknown, origin?: string) {
  const payload = body === undefined ? undefined : JSON.stringify(body)
  res.writeHead(status, {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...corsHeaders(origin),
    ...(payload === undefined ? {} : { 'Content-Type': 'application/json; charset=utf-8' }),
  })
  res.end(req.method === 'HEAD' ? undefined : payload)
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)
}

function missingPage(origin: string) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>短链已失效 · 小潮霸王</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b1118;color:#e8eef5;font:16px/1.6 system-ui,-apple-system,"PingFang SC",sans-serif}
main{max-width:22rem;padding:2rem;text-align:center}
h1{font-size:1.25rem;margin:0 0 .75rem}
p{margin:0 0 1.5rem;color:#a8b6c6}
a{display:inline-block;padding:.75rem 1.25rem;border-radius:999px;background:#36c5a0;color:#07130f;text-decoration:none;font-weight:600}
</style>
</head>
<body><main><h1>这个短链已失效</h1><p>游戏链接可能已经过期，或者地址不完整。打开小潮霸王，从游戏库重新分享即可。</p><a href="${escapeHtml(origin)}/#/library">返回大厅</a></main></body>
</html>`
}

@Controller('api/share-links')
class ShareLinksController {
  constructor(
    @Inject(ShareLinkStore) private readonly store: ShareLinkStore,
    @Inject(ShareLimit) private readonly limit: ShareLimit,
  ) {}

  @All()
  async create(@Req() req: IncomingMessage, @Res() res: ServerResponse) {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined
    if (req.method === 'OPTIONS') {
      if (!originAllowed(req, origin)) { send(req, res, 403, { error: 'origin_not_allowed' }); return }
      res.writeHead(204, { ...corsHeaders(origin), 'Access-Control-Max-Age': '600' }).end()
      return
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST, OPTIONS')
      send(req, res, 405, { error: 'method_not_allowed' }, origin)
      return
    }
    if (!originAllowed(req, origin)) { send(req, res, 403, { error: 'origin_not_allowed' }); return }
    const type = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase()
    if (type !== 'application/json') { send(req, res, 415, { error: 'json_required' }, origin); return }

    let input: unknown
    try {
      input = await readBody(req)
    } catch (error) {
      const status = error instanceof HttpException ? error.getStatus() : 400
      send(req, res, status, { error: status === 413 ? 'payload_too_large' : 'invalid_json' }, origin)
      return
    }
    let route: string
    try {
      route = normalizeShareRoute((input as { route?: unknown } | null)?.route)
    } catch (error) {
      if (!(error instanceof ShareRouteError)) process.stderr.write(`Share link validation failed: ${error instanceof Error ? error.message : String(error)}\n`)
      send(req, res, 400, { error: 'invalid_route', field: error instanceof ShareRouteError ? error.field : 'route' }, origin)
      return
    }
    try {
      // A route that is already known is answered before the throttle: opening a menu to play (or reloading the same
      // menu) must not spend the budget meant for creating new links.
      const existing = await this.store.find(route)
      if (existing) {
        send(req, res, 200, { ...existing, url: `${shortOrigin(req)}/s/${existing.code}` }, origin)
        return
      }
      if (!this.limit.allow(shareAddress(req))) { send(req, res, 429, { error: 'too_many_requests' }, origin); return }
      const link = await this.store.create(route)
      send(req, res, 200, { ...link, url: `${shortOrigin(req)}/s/${link.code}` }, origin)
    } catch (error) {
      process.stderr.write(`Share link creation failed: ${error instanceof Error ? error.message : String(error)}\n`)
      send(req, res, 503, { error: 'share_unavailable' }, origin)
    }
  }
}

@Controller()
class ShortLinkController {
  constructor(@Inject(ShareLinkStore) private readonly store: ShareLinkStore) {}

  @All('s/:code')
  async open(@Param('code') code: string, @Req() req: IncomingMessage, @Res() res: ServerResponse) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD')
      send(req, res, 405, { error: 'method_not_allowed' })
      return
    }
    let link
    try {
      link = await this.store.resolve(code)
    } catch (error) {
      process.stderr.write(`Short link lookup failed: ${error instanceof Error ? error.message : String(error)}\n`)
      send(req, res, 503, { error: 'share_unavailable' })
      return
    }
    if (!link) {
      const body = missingPage(requestOrigin(req))
      res.writeHead(404, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': String(Buffer.byteLength(body)),
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex',
        'X-Content-Type-Options': 'nosniff',
      })
      res.end(req.method === 'HEAD' ? undefined : body)
      return
    }
    res.writeHead(302, {
      Location: `${requestOrigin(req)}/#${link.route}`,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    })
    res.end()
  }
}

@Module({
  controllers: [ShareLinksController, ShortLinkController],
  providers: [
    { provide: ShareLimit, useFactory: () => new ShareLimit() },
    { provide: ShareLinkStore, useFactory: () => new ShareLinkStore(sharesDirectory()) },
  ],
})
export class SharesModule {}
