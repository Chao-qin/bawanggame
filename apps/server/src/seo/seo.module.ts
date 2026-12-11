import { All, Controller, Module, Req, Res } from '@nestjs/common'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { isLoopbackPeer } from '../common/http-response.js'

// Host headers are echoed into robots.txt/sitemap.xml, so only characters that can appear in a host:port (including
// bracketed IPv6 addresses) are accepted. The scheme may come from the proxy, but only from a loopback peer.
const HOST = /^[A-Za-z0-9.\-:[\]]+$/

function configuredOrigin() {
  // Render exposes the service's public origin; a custom domain is set explicitly through SITE_URL.
  const configured = process.env.SITE_URL?.trim() || process.env.RENDER_EXTERNAL_URL?.trim()
  if (!configured) return null
  try {
    const url = new URL(configured)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : null
  } catch {
    return null
  }
}

function siteOrigin(req: IncomingMessage) {
  const configured = configuredOrigin()
  if (configured) return configured
  const forwarded = isLoopbackPeer(req)
    ? String(req.headers['x-forwarded-proto'] ?? '').split(',')[0]?.trim()
    : ''
  const proto = forwarded === 'https' || forwarded === 'http'
    ? forwarded
    : (req.socket as { encrypted?: boolean }).encrypted ? 'https' : 'http'
  const host = String(req.headers.host ?? '')
  return HOST.test(host) ? `${proto}://${host}` : 'http://localhost'
}

function escapeXml(value: string) {
  return value.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`)
}

// The site uses a hash router (#/library/java), so every in-app page is the same document at /. The sitemap therefore
// has a single URL; listing fragments would be ignored by crawlers and reported as invalid sitemap entries.
function sitemap(origin: string) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${escapeXml(origin)}/</loc>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
  </url>
</urlset>
`
}

function robots(origin: string) {
  return `User-agent: *
Allow: /
Disallow: /admin
Disallow: /api/
Disallow: /__
Disallow: /collect
Disallow: /test/
Sitemap: ${origin}/sitemap.xml
`
}

function send(req: IncomingMessage, res: ServerResponse, contentType: string, body: string) {
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': String(Buffer.byteLength(body)),
    'Cache-Control': 'public, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
  })
  res.end(req.method === 'HEAD' ? undefined : body)
}

@Controller()
class SeoController {
  @All('robots.txt')
  robots(@Req() req: IncomingMessage, @Res() res: ServerResponse) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end()
      return
    }
    send(req, res, 'text/plain; charset=utf-8', robots(siteOrigin(req)))
  }

  @All('sitemap.xml')
  sitemap(@Req() req: IncomingMessage, @Res() res: ServerResponse) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end()
      return
    }
    send(req, res, 'application/xml; charset=utf-8', sitemap(siteOrigin(req)))
  }
}

@Module({ controllers: [SeoController] })
export class SeoModule {}
