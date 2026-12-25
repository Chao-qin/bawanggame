// The games each library tab offers besides those installed in this browser: the server's lists. The bundled Flash
// games live in flash-games.js. Shared by the library and the 「键盘」 page.
import { shownText } from './names.js'
import { MRP_CATALOG_URL, normalizeMrpEntry } from './maopao.js'
import { isEmbeddedHost } from './online.js'

function normalizeServerJar(game) {
  return {
    kind: 'j2me',
    file: game.file,
    name: game.name || game.file,
    vendor: shownText(game.vendor),
    suiteName: game.suiteName,
    version: game.version,
    desc: '',
    size: 0,
    iconUrl: typeof game.iconUrl === 'string' ? game.iconUrl : game.icon ? '/__icon?jar=' + encodeURIComponent(game.file) : null,
    local: false,
  }
}

function normalizeHtml5(game) {
  return {
    kind: 'html5',
    file: game.file,
    name: game.name || game.file,
    vendor: '',
    desc: game.description || '',
    size: Number(game.size) || 0,
    iconUrl: typeof game.icon === 'string' ? game.icon : null,
    local: false,
    orientation: game.orientation === 'portrait' || game.orientation === 'landscape' ? game.orientation : 'any',
  }
}

function normalizeLibretro(game) {
  return {
    kind: 'libretro',
    file: game.file,
    name: game.name || game.file,
    vendor: game.developer || '',
    desc: game.description || '',
    size: Number(game.size) || 0,
    iconUrl: null,
    local: false,
    system: game.system || 'nes',
    core: game.core || 'nes',
  }
}

export const SERVER_LISTS = {
  // The RN package serves a static manifest from APK assets; desktop keeps
  // the Node endpoint so its live catalog and icon extraction still work.
  j2me: { url: () => (isEmbeddedHost() ? '/jar-manifest.json' : '/__jars'), timeout: 8000, normalize: normalizeServerJar },
  maopao: { url: () => MRP_CATALOG_URL, timeout: 30000, normalize: normalizeMrpEntry },
  html5: { url: () => (isEmbeddedHost() ? '/html5-games/manifest.json' : '/__html5'), timeout: 8000, normalize: normalizeHtml5 },
  libretro: { url: () => (isEmbeddedHost() ? '/libretro-games/manifest.json' : '/__libretro'), timeout: 8000, normalize: normalizeLibretro },
}

/** The server's games of a type; a type without a list has none. */
export async function fetchServerGames(kind, signal) {
  const source = SERVER_LISTS[kind]
  if (!source) return []
  const response = await fetch(source.url(), { signal })
  if (!response.ok) throw new Error('HTTP ' + response.status)
  const list = await response.json()
  // A proxy or a stale static file can answer with an object; a list page must never spread that as games.
  if (!Array.isArray(list)) throw new Error('目录格式不正确')
  return list.map(source.normalize)
}
