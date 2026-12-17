import { PUBLIC_SITE_URL } from './share-links.js'

/** The packaged app serves static resources on loopback. Account and room requests still use the site server. */
export function serviceOrigin(location = globalThis.location, configured = import.meta.env?.VITE_SITE_URL) {
  if (new URLSearchParams(location?.search || '').get('host') !== 'rn') return ''
  try {
    const url = new URL(configured || PUBLIC_SITE_URL)
    if (url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) return url.origin
  } catch {}
  return PUBLIC_SITE_URL
}

export function serviceSocketUrl(path, query, location = globalThis.location) {
  const service = serviceOrigin(location)
  const base = service || `${location.protocol}//${location.host}`
  return base.replace(/^http/, 'ws') + path + '?' + query
}
