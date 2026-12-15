// Short game links. The lobby asks for a https://<site>/s/<code> address while the game menu opens, then writes only
// that address to the clipboard. A clipboard write must stay inside the tap's user activation: writing the long link
// first and replacing it after the network round trip is refused by iOS and some WebViews, leaving the long link on
// the clipboard. The server maps the code back to the full hash play route so the receiver still gets the same
// self-healing source fields. A failed or slow request is not an error for the player: the caller falls back to the
// original long link.
import { PUBLIC_SITE_URL } from './share-links.js'

const SHARE_PATH = '/api/share-links'
const TIMEOUT_MS = 2500
// A prepared code stays valid while the store keeps it; this only stops a page left open for days from copying a code
// evicted by the store cap or lost with an unpersisted deployment. Re-asking the server returns the same code.
export const SHORT_LINK_TTL_MS = 24 * 60 * 60 * 1000
// A long-lived page prepares one link per opened game menu; this only guards against unbounded growth.
const CACHE_MAX = 64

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

// A prepared link is either settled (`url` is a string) or still being created (`promise` resolves to the URL or '').
// The server returns the same code for the same route, so remembering it is safe for the life of the page.
const prepared = new Map()

/**
 * Starts the request for `route`, or reuses the one already running. Called when a game menu opens so the copy tap
 * has the short URL ready; a failed request is forgotten so the next share can try again.
 */
export function warmShortLink(route, options = {}) {
  if (!route) return Promise.resolve('')
  const now = options.now ?? Date.now
  const cached = prepared.get(route)
  if (cached && now() - cached.at < SHORT_LINK_TTL_MS) {
    return cached.url !== undefined ? Promise.resolve(cached.url) : cached.promise
  }
  if (cached) prepared.delete(route)
  const entry = { url: undefined, promise: undefined, at: now() }
  entry.promise = createShortLink(route, options).then((url) => {
    entry.url = url
    if (!url) prepared.delete(route)
    return url
  }).catch(() => {
    prepared.delete(route)
    return ''
  })
  prepared.set(route, entry)
  if (prepared.size > CACHE_MAX) {
    for (const [key, value] of prepared) {
      if (value.url) { prepared.delete(key); break }
    }
  }
  return entry.promise
}

/** The prepared short URL, or the request still producing it. A copy tap uses this to choose its one clipboard write. */
export function shortLinkFor(route, options = {}) {
  if (!route) return ''
  const now = options.now ?? Date.now
  const cached = prepared.get(route)
  if (cached && now() - cached.at < SHORT_LINK_TTL_MS) return cached.url !== undefined ? cached.url : cached.promise
  if (cached) prepared.delete(route)
  return warmShortLink(route, options)
}

/** Forgets prepared links. Only tests need this; the page keeps one small map. */
export function clearShortLinks() {
  prepared.clear()
}

/**
 * Copies the share link for `route` as one clipboard write when possible.
 *
 * A short link that is already prepared (the menu warmed it) is copied directly. While the request is still running,
 * `copyDeferred` writes a promise-backed ClipboardItem, which keeps the tap's activation and puts the short URL on
 * the clipboard when it arrives. Browsers without that capability get the long link immediately instead of a second
 * write that would be refused, and the caller keeps the prepared short link for the next tap.
 *
 * `current()` lets a later share win: once it returns false this call stops writing the clipboard or a notice and
 * returns `{ stale: true }`.
 */
export async function copyShareLink(route, options = {}) {
  const { longUrl, copy, copyDeferred, current = () => true } = options
  if (!longUrl || typeof copy !== 'function') throw new Error('没有可复制的内容')
  if (!current()) return { stale: true }

  const short = options.short ?? shortLinkFor(route, options)
  if (typeof short === 'string') {
    if (short) {
      try {
        await copy(short)
        if (!current()) return { stale: true }
        return { link: short, short: true }
      } catch (_) {
        // The long link below is still a usable share.
      }
    }
    await copy(longUrl)
    if (!current()) return { stale: true }
    return { link: longUrl, short: false }
  }

  if (short && typeof short.then === 'function' && typeof copyDeferred === 'function') {
    // A promise-backed clipboard write cannot be cancelled once handed to the browser, so the content resolves to a
    // refusal when a later share has already won. That keeps the older game from overwriting the newer clipboard.
    const guarded = Promise.resolve(short).then((url) => {
      if (!current()) throw new Error('stale share')
      return url || longUrl
    })
    // A browser without deferred clipboard support never consumes `guarded`; this keeps that refusal handled.
    guarded.catch(() => {})
    try {
      const link = await copyDeferred(guarded, longUrl)
      if (link !== null) {
        if (!current()) return { stale: true }
        return link && link !== longUrl ? { link, short: true } : { link: longUrl, short: false }
      }
    } catch (_) {
      // The deferred write was refused; the long link is copied below unless a later share has won meanwhile.
      if (!current()) return { stale: true }
    }
  }

  if (!current()) return { stale: true }
  await copy(longUrl)
  if (!current()) return { stale: true }
  return { link: longUrl, short: false }
}
