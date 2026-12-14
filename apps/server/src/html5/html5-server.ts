import { createServer } from 'node:http'
import { promises as fs } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'
import { HTML5_ROOT } from '../common/project-paths.js'

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp',
  '.wasm': 'application/wasm', '.woff2': 'font/woff2',
}

/** Games may draw, run scripts and read their own files, but not call out, frame the site or change the base URL. */
const CSP = [
  "default-src 'none'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ')

function underRoot(base: string, file: string) {
  return file === base || file.startsWith(base + sep)
}

/**
 * The HTML5 games origin. It serves only the catalogue folder and the bridge, so a game cannot reach the app's
 * documents or APIs even if its sandbox were removed.
 */
export function createHtml5Server({ root = HTML5_ROOT } = {}) {
  const base = resolve(root)
  return createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
    let target = ''
    try { target = decodeURIComponent(url.pathname) } catch { return res.writeHead(400).end() }
    let file = ''
    if (target === '/html5/bridge.js') file = resolve(base, 'bridge.js')
    else if (target.startsWith('/html5-games/')) file = resolve(base, target.slice('/html5-games/'.length))
    if (!file || !underRoot(base, file)) return res.writeHead(404).end()
    let body: Buffer
    try {
      const stat = await fs.stat(file)
      if (!stat.isFile()) return res.writeHead(404).end()
      body = await fs.readFile(file)
    } catch { return res.writeHead(404).end() }
    res.writeHead(200, {
      'Content-Type': MIME[extname(file).toLowerCase()] || 'application/octet-stream',
      'Content-Length': String(body.byteLength),
      'Cache-Control': 'no-cache',
      'Content-Security-Policy': CSP,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Resource-Policy': 'cross-origin',
    })
    res.end(body)
  })
}