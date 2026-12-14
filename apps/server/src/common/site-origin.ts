import type { IncomingMessage } from 'node:http'
import { isLoopbackPeer } from './http-response.js'

// Public origin of a deployment. RENDER_EXTERNAL_URL is set by Render; SITE_URL names a custom domain explicitly and
// wins when both are present and valid, so a service moved behind its own domain keeps one canonical origin. An
// unparsable SITE_URL falls through to the platform origin instead of silently disabling both features that read this.
export function configuredOrigin(env: NodeJS.ProcessEnv = process.env) {
  for (const candidate of [env.SITE_URL, env.RENDER_EXTERNAL_URL]) {
    const configured = candidate?.trim()
    if (!configured) continue
    try {
      const url = new URL(configured)
      if (url.protocol === 'http:' || url.protocol === 'https:') return url.origin
    } catch {
      // Try the next candidate.
    }
  }
  return null
}

// Host headers are echoed into HTML and robots.txt/sitemap.xml, so only characters that can appear in a host:port
// (including bracketed IPv6 addresses) are accepted.
export const HOST = /^[A-Za-z0-9.\-:[\]]+$/

/**
 * The public origin of this request. A configured site origin wins; otherwise the request's own scheme and Host are
 * used, believing X-Forwarded-Proto only from the loopback nginx in the Docker image. The result is always a valid
 * http(s) origin, so a short link, a canonical sitemap entry or a redirect never inherits an unusable Host.
 */
const APP_LINK_HOST = 'bawanggame.asia'
const APP_LINK_SHORT_FALLBACK = 'https://www.bawanggame.asia'

/**
 * The origin used on a newly created short link. It may differ from the canonical site origin: Android App Links
 * claim the bare host, and an installed APK cannot resolve a `/s/` path, so short links use an origin the app does not
 * claim (`SHORT_URL_ORIGIN`, production `https://www.bawanggame.asia`). When the variable is unset, this production
 * host gets that fallback automatically; every other deployment keeps its own request origin.
 */
export function shortOrigin(req: IncomingMessage, env: NodeJS.ProcessEnv = process.env) {
  const value = String(env.SHORT_URL_ORIGIN ?? '').trim()
  if (value) {
    try {
      const url = new URL(value)
      if (url.protocol === 'http:' || url.protocol === 'https:') return url.origin
    } catch {
      // Fall through to the request origin.
    }
  }
  const origin = requestOrigin(req)
  try {
    if (new URL(origin).hostname.toLowerCase() === APP_LINK_HOST) return APP_LINK_SHORT_FALLBACK
  } catch {
    // A malformed request origin cannot be compared; use it as requestOrigin already sanitized it.
  }
  return origin
}

export function requestOrigin(req: IncomingMessage) {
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
