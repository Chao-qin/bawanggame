// Shareable game links and the small set of source fields that make a link self-healing: a receiver without the
// game can download it from the same store or URL before playing. The lobby's game menu and the app's home-screen
// shortcut both build links here, and App.jsx turns them back into a play route.

export const PUBLIC_SITE_URL = 'https://bawanggame.asia'

const J2ME_STORE_ID = /^\d{1,8}$/
const FLASH_STORE_PATH = /\/__flash\/download\/([A-Za-z0-9-]+)\/?$/i

/** The Flash store code inside a stored source URL (`/__flash/download/<code>`), or ''. */
export function flashStoreCode(sourceUrl) {
  if (!sourceUrl) return ''
  try {
    const match = FLASH_STORE_PATH.exec(new URL(String(sourceUrl), PUBLIC_SITE_URL).pathname)
    return match ? match[1].toUpperCase() : ''
  } catch (_) {
    return ''
  }
}

/** Where a game on this device can be downloaded again, as link fields; null when it has no online source. */
export function shareSource(game) {
  if (!game) return null
  if (game.kind === 'maopao') return { src: 'mrp' }
  if (game.kind === 'j2me') {
    // A server JAR is served by the site itself.
    if (!game.local) return { src: 'jar' }
    const id = game.sourceId == null ? '' : String(game.sourceId)
    return J2ME_STORE_ID.test(id) ? { src: 'store', id } : null
  }
  if (game.kind === 'flash') {
    if (!game.local) return { src: 'bundled' }
    const code = flashStoreCode(game.sourceUrl)
    if (code) return { src: 'flash', code }
    return /^https?:\/\//i.test(game.sourceUrl || '') ? { src: 'swf', url: game.sourceUrl } : null
  }
  return null
}

/** What a link asks this device to do. Pure, so the routing tests do not need a browser. */
export function directSource(game) {
  if (!game) return 'unknown'
  if (game.src) return game.src
  if (game.local) {
    // A URL copied from the address bar may carry the store fields without `src`; they are enough to restore it.
    const source = shareSource(game)
    return source && ['store', 'flash', 'swf'].includes(source.src) ? source.src : 'local'
  }
  if (game.kind === 'j2me') return 'jar'
  if (game.kind === 'flash') return 'bundled'
  if (game.kind === 'maopao') return 'mrp'
  return 'unknown'
}

/** True when opening the link will have to fetch something before the game can start. */
export function needsDirectDownload(game) {
  return ['store', 'flash', 'swf', 'local'].includes(directSource(game))
}

/** Link fields from the URL of a play route. */
export function sourceFromQuery(query) {
  const src = String(query.get('src') || '').trim()
  if (!src) return null
  const source = { src }
  if (query.get('id')) source.sourceId = query.get('id')
  if (query.get('url')) source.sourceUrl = query.get('url')
  if (query.get('code')) source.storeCode = query.get('code').toUpperCase()
  return source
}

/** The play route of a game, with its source when the game has one. `local` follows the game's own flag. */
export function buildPlayRoute(game, tab = 'j2me') {
  const params = new URLSearchParams()
  params.set('tab', tab)
  params.set('name', game.name || game.file)
  if (game.local) params.set('local', '1')
  if (game.src) params.set('src', game.src)
  if (game.sourceId) params.set('id', String(game.sourceId))
  if (game.sourceUrl) params.set('url', game.sourceUrl)
  if (game.storeCode) params.set('code', game.storeCode)
  return '/play/' + encodeURIComponent(game.kind) + '/' + encodeURIComponent(game.file) + '?' + params.toString()
}

/** A receiver-facing route: never `local=1`, because the receiver may not have the bytes yet. */
export function shareRoute(game, tab = 'j2me') {
  const source = shareSource(game)
  if (!source) return ''
  return buildPlayRoute({
    ...game,
    local: false,
    src: source.src,
    sourceId: source.id || '',
    sourceUrl: source.url || '',
    storeCode: source.code || '',
  }, tab)
}

/** The route a same-device shortcut uses: the game as it is now, source and local bytes included. */
export function shortcutRoute(game, tab = 'j2me') {
  return shareRoute(game, tab) || buildPlayRoute(game, tab)
}

/** The public origin for links. Local dev, an app WebView and a packaged page share the production address. */
export function shareOrigin(locationLike = globalThis.location, configured = import.meta.env?.VITE_SITE_URL) {
  const value = String(configured || '').trim().replace(/\/+$/, '')
  if (/^https?:\/\//i.test(value)) return value
  const protocol = locationLike?.protocol
  const hostname = locationLike?.hostname || ''
  if ((protocol === 'http:' || protocol === 'https:') && hostname && !/^(localhost|127\.0\.0\.1|\[::1\])$/i.test(hostname)) {
    return `${protocol}//${locationLike.host}`
  }
  return PUBLIC_SITE_URL
}

/** An absolute address for a play route; the site uses a hash router, so the route follows `#`. */
export function absolutePlayUrl(route, locationLike = globalThis.location, configured = import.meta.env?.VITE_SITE_URL) {
  return shareOrigin(locationLike, configured) + '/#' + route.replace(/^#/, '')
}
