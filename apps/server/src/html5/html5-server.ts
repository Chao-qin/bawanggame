import { createServer } from 'node:http'
import { promises as fs } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'
import { HTML5_ROOT } from '../common/project-paths.js'
import { HTML5_CSP } from './csp.js'

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp',
  '.wasm': 'application/wasm', '.woff2': 'font/woff2',
}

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
      'Content-Security-Policy': HTML5_CSP,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Resource-Policy': 'cross-origin',
    })
    res.end(body)
  })
}