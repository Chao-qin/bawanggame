// HTML5 games run in a sandboxed frame without same-origin access. The app owns their saves and passes them over the
// bridge (/html5/bridge.js); these helpers keep the URL and the stored JSON in one place.
export const HTML5_BRIDGE_SOURCE = 'xiaochao-html5'
export const HTML5_APP_SOURCE = 'xiaochao-app'
export const HTML5_SAVE_PREFIX = 'xiaochao.html5.save.'
const HTML5_AT_PREFIX = 'xiaochao.html5.at.'

/** The frame URL for a catalogue file, or null for anything that tries to leave the catalogue folder. */
function originBase(origin) {
  if (!origin) return ''
  try {
    const url = new URL(origin)
    return /^https?:$/.test(url.protocol) ? url.origin : null
  } catch { return null }
}

export function html5FileUrl(file, origin = '') {
  if (typeof file !== 'string' || !file || file.startsWith('/') || file.includes('\\') || file.includes('..')) return null
  if (!/^[\w.-]+(\/[\w.-]+)*\/index\.html$/i.test(file)) return null
  const base = originBase(origin)
  if (base === null) return null
  return `${base}/html5-games/${file}`
}

export function html5IsIsolatedOrigin(origin = '', appOrigin = '') {
  if (!origin || !appOrigin) return false
  try {
    const game = new URL(origin)
    const app = new URL(appOrigin)
    if (!/^https?:$/.test(game.protocol) || !/^https?:$/.test(app.protocol)) return false
    return game.origin !== app.origin
  } catch { return false }
}

export function html5Sandbox(origin = '', appOrigin = '') {
  return html5IsIsolatedOrigin(origin, appOrigin)
    ? 'allow-scripts allow-same-origin allow-pointer-lock allow-forms'
    : 'allow-scripts allow-pointer-lock allow-forms'
}

export function html5SaveKey(file) {
  return `${HTML5_SAVE_PREFIX}${file}`
}

export function html5SaveAtKey(file) {
  return `${HTML5_AT_PREFIX}${file}`
}

export function readHtml5Save(raw) {
  if (typeof raw !== 'string' || !raw) return null
  try { return JSON.parse(raw) } catch { return null }
}

/** Stores any JSON value; `false` means storage refused it (quota, private mode). */
export function writeHtml5Save(storage, file, value) {
  try {
    storage.setItem(html5SaveKey(file), JSON.stringify(value ?? null))
    storage.setItem(html5SaveAtKey(file), String(Date.now()))
    return true
  } catch { return false }
}

const TYPES = new Set(['ready', 'save-read', 'save-write', 'quit', 'physical-input', 'physical-release'])

export function readHtml5Message(data) {
  if (!data || data.source !== HTML5_BRIDGE_SOURCE || !TYPES.has(data.type)) return null
  return { type: data.type, payload: data.payload }
}
