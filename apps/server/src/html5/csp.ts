/** The policy of the separate games origin: the game may draw, script and read its own files, nothing else. */
export const HTML5_CSP = [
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

/**
 * The same policy for the same-origin fallback. That frame is sandboxed without `allow-same-origin`, so its document
 * origin is opaque and `'self'` matches nothing; the app origin and the two game paths are named explicitly instead.
 * Both schemes are listed because the request origin may be `http` behind a proxy that terminates TLS.
 */
export function html5FallbackCsp(origin: string) {
  const base = String(origin || '').replace(/\/+$/, '')
  const alternate = base.startsWith('https:')
    ? base.replace(/^https:/, 'http:')
    : base.replace(/^http:/, 'https:')
  const files = [`${base}/html5-games/`, `${base}/html5/bridge.js`, `${alternate}/html5-games/`, `${alternate}/html5/bridge.js`].join(' ')
  return [
    "default-src 'none'",
    `script-src 'unsafe-inline' ${files}`,
    `style-src 'unsafe-inline' ${files}`,
    `img-src data: blob: ${files}`,
    `media-src blob: ${files}`,
    `font-src data: ${files}`,
    `connect-src ${files}`,
    `worker-src blob: ${files}`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ')
}