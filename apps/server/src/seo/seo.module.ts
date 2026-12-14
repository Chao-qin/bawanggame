import { All, Controller, Module, Req, Res } from '@nestjs/common'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { isLoopbackPeer } from '../common/http-response.js'
import { HOST, configuredOrigin } from '../common/site-origin.js'

// Android App Links: shared https game links open the app once this certificate is verified for bawanggame.asia. The
// fingerprint is public (it is the release certificate CI signs the APK with); ANDROID_CERT_SHA256 overrides it.
const ANDROID_PACKAGE = 'com.xiaochao.bawang'
const ANDROID_CERT_SHA256 = '28:D1:E1:20:E9:AA:A4:A4:A6:45:45:E4:30:07:58:A4:9A:A8:78:66:08:17:AA:62:A7:DF:64:1B:06:AF:17:3F'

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

function androidAssetLinks() {
  return JSON.stringify([{
    relation: ['delegate_permission/common.handle_all_urls'],
    target: {
      namespace: 'android_app',
      package_name: ANDROID_PACKAGE,
      sha256_cert_fingerprints: [String(process.env.ANDROID_CERT_SHA256 ?? ANDROID_CERT_SHA256).trim()],
    },
  }], null, 2)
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

  @All('.well-known/assetlinks.json')
  assetLinks(@Req() req: IncomingMessage, @Res() res: ServerResponse) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end()
      return
    }
    send(req, res, 'application/json; charset=utf-8', androidAssetLinks())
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
