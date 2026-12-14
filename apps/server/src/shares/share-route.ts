// The only routes a short link may point at. A short link is a public, server-written redirect target, so anything
// outside a play route, a recoverable source or the known query fields is rejected instead of being stored. The
// normalizer is pure: the HTTP layer and the store both depend on one canonical spelling, which also makes repeated
// shares of the same game reuse one code.

export const SHARE_KINDS = new Set(['j2me', 'flash', 'maopao', 'local-revival'])
export const SHARE_SOURCES = new Set(['jar', 'store', 'flash', 'swf', 'bundled', 'mrp'])
export const SHARE_TABS = new Set(['j2me', 'maopao', 'flash', 'flash-store', 'store'])
export const SHARE_ROUTE_MAX = 2048
export const SHARE_NAME_MAX = 120
export const SHARE_FILE_MAX = 200

// URLSearchParams ordering of buildPlayRoute(), minus `local`: a receiver never gets bytes from the sender's device.
const PARAM_ORDER = ['tab', 'name', 'src', 'id', 'url', 'code'] as const
const ALLOWED = new Set<string>(PARAM_ORDER)
const KIND = /^\d{1,8}$/
const STORE_CODE = /^[A-Za-z0-9-]{1,64}$/
const CONTROL = /[\u0000-\u001f\u007f]/

export class ShareRouteError extends Error {
  constructor(readonly field: string) {
    super(`Invalid share route: ${field}`)
    this.name = 'ShareRouteError'
  }
}

const textLength = (value: string) => [...value].length

function routeText(input: unknown) {
  if (typeof input !== 'string') throw new ShareRouteError('route')
  const raw = input.trim()
  if (!raw || raw.length > SHARE_ROUTE_MAX) throw new ShareRouteError('route')
  // A caller may paste the complete share URL instead of only its hash route. Only the hash is the route; a bare
  // path keeps its query string but never an origin, so a foreign host cannot steer the redirect.
  if (/^https?:\/\//i.test(raw)) {
    const url = new URL(raw)
    return url.hash.length > 1 ? url.hash.slice(1) : url.pathname + url.search
  }
  return raw.startsWith('#') ? raw.slice(1) : raw
}

function decode(value: string, field: string) {
  try {
    return decodeURIComponent(value)
  } catch {
    throw new ShareRouteError(field)
  }
}

function one(params: URLSearchParams, name: string) {
  const values = params.getAll(name)
  if (values.length > 1) throw new ShareRouteError(name)
  return values[0]
}

/**
 * Canonical `/play/<kind>/<file>?tab=&name=&src=&id=&url=&code=` route, or a ShareRouteError. Absolute input URLs
 * are reduced to their hash route, so the returned value can always be concatenated after `/#`.
 */
export function normalizeShareRoute(input: unknown): string {
  const raw = routeText(input)
  let url: URL
  try {
    url = new URL(raw, 'https://share.invalid')
  } catch {
    throw new ShareRouteError('route')
  }
  if (url.origin !== 'https://share.invalid') throw new ShareRouteError('route')
  const match = /^\/play\/([^/]+)\/([^/]+)$/.exec(url.pathname)
  if (!match) throw new ShareRouteError('route')
  const kind = decode(match[1], 'kind')
  const file = decode(match[2], 'file')
  if (!SHARE_KINDS.has(kind)) throw new ShareRouteError('kind')
  if (!file || textLength(file) > SHARE_FILE_MAX || CONTROL.test(file)) throw new ShareRouteError('file')

  for (const name of url.searchParams.keys()) {
    if (!ALLOWED.has(name)) throw new ShareRouteError(name)
  }
  if (url.searchParams.has('local')) throw new ShareRouteError('local')

  const params = new URLSearchParams()
  const tab = one(url.searchParams, 'tab')
  if (tab !== undefined) {
    if (!SHARE_TABS.has(tab)) throw new ShareRouteError('tab')
    params.set('tab', tab)
  }
  const name = one(url.searchParams, 'name')
  if (name !== undefined) {
    if (!name || textLength(name) > SHARE_NAME_MAX || CONTROL.test(name)) throw new ShareRouteError('name')
    params.set('name', name)
  }
  const src = one(url.searchParams, 'src')
  if (!src || !SHARE_SOURCES.has(src)) throw new ShareRouteError('src')
  params.set('src', src)

  const id = one(url.searchParams, 'id')
  if (id !== undefined) {
    if (!KIND.test(id)) throw new ShareRouteError('id')
    params.set('id', id)
  }
  const link = one(url.searchParams, 'url')
  if (link !== undefined) {
    let parsed: URL
    try { parsed = new URL(link) } catch { throw new ShareRouteError('url') }
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || link.length > SHARE_ROUTE_MAX) {
      throw new ShareRouteError('url')
    }
    params.set('url', parsed.href)
  }
  const code = one(url.searchParams, 'code')
  if (code !== undefined) {
    if (!STORE_CODE.test(code)) throw new ShareRouteError('code')
    params.set('code', code.toUpperCase())
  }

  // A payload of the wrong shape is worse than no link: each recoverable source names exactly the field the receiver
  // needs to find the game again.
  if (src === 'store' && id === undefined) throw new ShareRouteError('id')
  if (src === 'flash' && code === undefined) throw new ShareRouteError('code')
  if (src === 'swf' && link === undefined) throw new ShareRouteError('url')

  return `/play/${encodeURIComponent(kind)}/${encodeURIComponent(file)}?${params.toString()}`
}
