// Short game links. The lobby copies a https://<site>/s/<code> address when the server can mint one; the server maps
// the code back to the full hash play route so the receiver still gets the same self-healing source fields. A failed or
// slow request is not an error for the player: the caller falls back to the original long link.
import { PUBLIC_SITE_URL } from './share-links.js'

const SHARE_PATH = '/api/share-links'
const TIMEOUT_MS = 2500

/**
 * Where to create a short link. A full VITE_SHARE_URL wins; `off` disables short links. The packaged app page runs on
 * its own localhost server, so it asks the public site instead (the server accepts that localhost origin); a normal
 * browser page uses its own origin.
 */
export function shareApiUrl(configured = import.meta.env?.VITE_SHARE_URL, locationLike = globalThis.location, embedded) {
  const value = String(configured || '').trim()
  if (value === 'off') return ''
  if (/^https?:\/\//i.test(value)) return value
  const packaged = embedded ?? (new URLSearchParams(locationLike?.search || '').get('host') === 'rn')
  if (packaged) return PUBLIC_SITE_URL + SHARE_PATH
  const protocol = locationLike?.protocol
  if (protocol === 'http:' || protocol === 'https:') return SHARE_PATH
  return PUBLIC_SITE_URL + SHARE_PATH
}

/**
 * Copies `longUrl` first, still inside the tap's user activation, then replaces it with a short link when the server
 * answers. `current()` lets a later share win: once it returns false this call stops writing the clipboard or a notice
 * and returns `{ stale: true }`. A failed second copy keeps the long link that is already on the clipboard.
 */
export async function copyShareLink(route, options = {}) {
  const { longUrl, copy, current = () => true } = options
  const create = options.create ?? createShortLink
  if (!longUrl || typeof copy !== 'function') throw new Error('没有可复制的内容')
  await copy(longUrl)
  if (!current()) return { stale: true }
  const short = await create(route)
  if (!current()) return { stale: true }
  if (short) {
    try {
      await copy(short)
      if (!current()) return { stale: true }
      return { link: short, short: true }
    } catch (_) {
      // The long link is still copied; report it rather than claiming a short link that never made the clipboard.
    }
  }
  return { link: longUrl, short: false }
}

/** Creates a short link for `route`, or '' when the service is unavailable, rejects the route or answers late. */
export async function createShortLink(route, options = {}) {
  if (!route) return ''
  const api = options.api ?? shareApiUrl(options.configured, options.location, options.embedded)
  const fetchImpl = options.fetchImpl ?? globalThis.fetch
  if (!api || typeof fetchImpl !== 'function') return ''
  const controller = typeof AbortController === 'function' ? new AbortController() : null
  const timeout = options.timeout ?? TIMEOUT_MS
  const timer = controller ? setTimeout(() => controller.abort(), timeout) : null
  try {
    const response = await fetchImpl(api, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ route }),
      credentials: 'omit',
      ...(controller ? { signal: controller.signal } : {}),
    })
    if (!response?.ok) return ''
    const body = await response.json()
    return typeof body?.url === 'string' && /^https?:\/\//i.test(body.url) ? body.url : ''
  } catch (_) {
    return ''
  } finally {
    if (timer) clearTimeout(timer)
  }
}
