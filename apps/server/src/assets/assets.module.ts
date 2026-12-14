import { All, Controller, Injectable, Inject, Module, Req, Res } from '@nestjs/common'
import { createReadStream, promises as fs } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { extname, join, resolve, sep } from 'node:path'
import { createGzip } from 'node:zlib'
import { requestUrl } from '../common/http-response.js'
import { HTML5_ROOT, J2ME_ROOT, LIBRETRO_ROOT, JARS_ROOT, MRP_ROOT, MRP_RUNTIME_ROOT, WEB_ROOT } from '../common/project-paths.js'
import { configuredOrigin } from '../common/site-origin.js'
import { html5FallbackCsp } from '../html5/csp.js'
import { isLegacyHost, isMigrationTarget, legacyHosts, migrationNoticeHtml, redirectSeconds } from '../legacy/legacy-notice.js'

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.otf': 'font/otf',
  '.jar': 'application/java-archive', '.mrp': 'application/octet-stream',
}

function safeWebPath(urlPath: string) {
  const decoded = decodeURIComponent(urlPath.split('?')[0])
  const target = resolve(WEB_ROOT, decoded.replace(/^\/+/, ''))
  if (target !== WEB_ROOT && !target.startsWith(WEB_ROOT + sep)) return null
  return target
}

function mappedPath(urlPath: string) {
  const path = decodeURIComponent(urlPath.split('?')[0]).replace(/^\/+/, '')
  if (path === 'html5/bridge.js') return join(HTML5_ROOT, 'bridge.js')
  const aliases: Array<[string, string]> = [
    ['bld/', join(J2ME_ROOT, 'bld') + sep], ['config/', join(J2ME_ROOT, 'config') + sep],
    ['java/', join(J2ME_ROOT, 'java') + sep], ['libs/', join(J2ME_ROOT, 'libs') + sep],
    ['style/', join(J2ME_ROOT, 'style') + sep], ['jar/', JARS_ROOT + sep],
    ['maopao/', MRP_ROOT + sep], ['runtime/j2me/', J2ME_ROOT + sep], ['runtime/mrp/', MRP_RUNTIME_ROOT + sep],
    ['html5-games/', HTML5_ROOT + sep], ['libretro-games/', LIBRETRO_ROOT + sep],
  ]
  for (const [prefix, base] of aliases) {
    if (path.startsWith(prefix)) {
      const target = resolve(base, path.slice(prefix.length))
      if (target === base.slice(0, -1) || target.startsWith(base)) return target
      return null
    }
  }
  const runtimeFiles = new Set(['btroom.js', 'compat.html', 'debug-graphics.js', 'debug-native.js', 'files.js', 'keymap.js', 'keypad-canvas.js', 'layout.js', 'panel.js', 'runtime-extras.js', 'screen.js', 'touch-layout.js', 'touchpad.js', 'ui-feedback.js'])
  if (runtimeFiles.has(path)) return join(J2ME_ROOT, path)
  if (path === 'mrp-runtime.js') return join(MRP_RUNTIME_ROOT, path)
  return safeWebPath(urlPath)
}

// .uc2 / .ext are the MRP runtime's bitmap fonts and native library (vmrp_v1.0/fs): ~3.6MB that gzip to ~0.9MB and
// are fetched on every MRP launch. JARs, MRPs and images are already compressed.
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.svg', '.wasm', '.uc2', '.ext'])

// Names that change whenever their content does: Vite's hashed bundles (/assets/), Ruffle's hashed wasm
// (/ruffle/, staged by apps/web/scripts/stage-flash-assets.mjs) and runtime scripts requested with the runtime
// version (?v=, apps/web/src/runtime/loadScript.js; /ruffle/ruffle.js is one of them). Bump RUNTIME_VERSION whenever
// a runtime script changes or Ruffle is upgraded. The browser may keep these without revalidating — a launch
// otherwise spends one round trip per runtime file on 304s.
const HASHED_RUFFLE = /^\/ruffle\/ruffle_web[\w-]*\.[A-Z0-9]{8}\.wasm$/
function immutableRequest(url: URL) {
  return url.searchParams.has('v') || url.pathname.startsWith('/assets/') || HASHED_RUFFLE.test(url.pathname)
}
/** A single byte range. 'unsatisfiable' is a 416; null means serve the whole file. */
function parseRange(header: string | undefined, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(String(header ?? '').trim())
  if (!match || (!match[1] && !match[2])) return null
  let start: number
  let end: number
  if (!match[1]) {
    const suffix = Number(match[2])
    if (!(suffix > 0)) return 'unsatisfiable' as const
    start = Math.max(0, size - suffix)
    end = size - 1
  } else {
    start = Number(match[1])
    end = match[2] ? Number(match[2]) : size - 1
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= size || end < start) return 'unsatisfiable' as const
  return { start, end: Math.min(end, size - 1) }
}

// A retired domain answers the document with a countdown to SITE_URL instead of the app. Assets keep being served, so
// the notice needs no external request, and the redirect keeps the query string and hash the visitor arrived with.
const DOCUMENT = join(WEB_ROOT, 'index.html')
const HTML5_BASE = resolve(HTML5_ROOT)

/** Same-origin HTML5 fallback still gets the game policy; its sandboxed document has an opaque origin. */
function isHtml5Asset(target: string) {
  return target === join(HTML5_BASE, 'bridge.js') || target.startsWith(HTML5_BASE + sep)
}

@Injectable()
export class AssetsService {
  async send(req: IncomingMessage, res: ServerResponse) {
    const url = requestUrl(req)
    const target = this.resolveTarget(url)
    if (this.sendMigrationNotice(req, res, target)) return
    if (!target || !(await this.sendFile(req, res, target, immutableRequest(url)))) res.writeHead(404).end('Not found')
  }

  // A malformed escape is not a file; answer 404 instead of letting decodeURIComponent throw out of the route.
  private resolveTarget(url: URL) {
    try {
      return mappedPath(url.pathname === '/' ? '/index.html' : url.pathname)
    } catch {
      return null
    }
  }

  // Whether the request is the document is decided on the resolved path, so /%2Findex.html and /index%2Ehtml cannot
  // slip past the notice and load the app from a retired domain.
  private sendMigrationNotice(req: IncomingMessage, res: ServerResponse, target: string | null) {
    if (target !== DOCUMENT) return false
    if (req.method !== 'GET' && req.method !== 'HEAD') return false
    if (!isLegacyHost(req.headers.host, legacyHosts())) return false
    const origin = configuredOrigin()
    if (!origin) return false
    // A canonical host listed in LEGACY_HOSTS by mistake would redirect to the page it is already on, forever.
    if (isMigrationTarget(req.headers.host, origin)) return false
    const body = migrationNoticeHtml({ target: origin, seconds: redirectSeconds() })
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': String(Buffer.byteLength(body)),
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
      'X-Content-Type-Options': 'nosniff',
    })
    res.end(req.method === 'HEAD' ? undefined : body)
    return true
  }

  private async sendFile(req: IncomingMessage, res: ServerResponse, target: string, immutable: boolean) {
    try {
      const stat = await fs.stat(target)
      if (!stat.isFile()) return false
      // no-cache keeps every other request revalidated; the ETag turns an unchanged runtime file into a 304 instead
      // of a full download (the J2ME runtime is several MB of scripts loaded on every game launch).
      const etag = `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`
      const headers: Record<string, string> = {
        'Content-Type': MIME[extname(target)] ?? 'application/octet-stream',
        'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
        ETag: etag,
        Vary: 'Accept-Encoding',
      }
      if (isHtml5Asset(target)) {
        headers['X-Content-Type-Options'] = 'nosniff'
        headers['Referrer-Policy'] = 'no-referrer'
        // Never reflect the request Host into a policy. Deployments that want the same-origin fallback isolated set
        // SITE_URL (or use HTML5_PORT/HTML5_ORIGIN); without it the sandbox still isolates the frame.
        const siteOrigin = configuredOrigin()
        if (siteOrigin) headers['Content-Security-Policy'] = html5FallbackCsp(siteOrigin)
      }
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, headers).end()
        return true
      }
      // Downloads resume with a Range request. A gzip representation cannot be ranged over by byte position, so a
      // ranged request always asks for the file as stored.
      const ifRange = req.headers['if-range']
      const range = ifRange === undefined || ifRange === etag ? parseRange(req.headers.range, stat.size) : null
      if (range === 'unsatisfiable') {
        res.writeHead(416, { 'Accept-Ranges': 'bytes', 'Content-Range': `bytes */${stat.size}`, 'Cache-Control': headers['Cache-Control'] }).end()
        return true
      }
      headers['Accept-Ranges'] = 'bytes'
      if (range) {
        res.writeHead(206, {
          ...headers,
          'Content-Range': `bytes ${range.start}-${range.end}/${stat.size}`,
          'Content-Length': String(range.end - range.start + 1),
        })
        const part = createReadStream(target, { start: range.start, end: range.end })
        part.on('error', () => res.destroy())
        part.pipe(res)
        return true
      }
      const gzip = COMPRESSIBLE.has(extname(target)) && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))
      if (gzip) headers['Content-Encoding'] = 'gzip'
      else headers['Content-Length'] = String(stat.size)
      res.writeHead(200, headers)
      const file = createReadStream(target)
      file.on('error', () => res.destroy())
      if (gzip) file.pipe(createGzip()).pipe(res)
      else file.pipe(res)
      return true
    } catch { return false }
  }
}

// Catch-all: AppModule imports this module last so every API route is matched before it.
@Controller()
class AssetsController {
  constructor(@Inject(AssetsService) private readonly assets: AssetsService) {}

  @All('*')
  async serve(@Req() req: IncomingMessage, @Res() res: ServerResponse) {
    await this.assets.send(req, res)
  }
}

@Module({ controllers: [AssetsController], providers: [AssetsService] })
export class AssetsModule {}
