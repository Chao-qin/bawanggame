// 冒泡 (MRP) catalog entries and where each game's file is loaded from.
// The catalog (/maopao/hall/manifest.json) lists every known game. A packed site or app carries only some of them
// (bundled: true); the rest have bundled: false and load from the public vmrp mirror, which allows cross-origin
// reads. A catalog without the flag (the desktop server's full vendor checkout) has every game locally.
import { shownText } from './names.js'
import artwork from './mrp-artwork.json' with { type: 'json' }

export const MRP_CATALOG_URL = '/maopao/hall/manifest.json'
export const MRP_REMOTE_BASE = 'https://vmrp.github.io/public/mrps/'
const LOCAL_BASE = '/maopao/public/mrps/'

export function normalizeMrpEntry(entry) {
  const image = Object.hasOwn(artwork, entry.file) ? artwork[entry.file] : null
  return {
    kind: 'maopao',
    file: entry.file,
    name: entry.name || entry.file,
    vendor: shownText(entry.vendor),
    desc: shownText(entry.desc),
    size: entry.size || 0,
    iconUrl: typeof entry.iconUrl === 'string' ? entry.iconUrl : image ? '/mrp-artwork/' + image : null,
    bundled: entry.bundled !== false,
    compat: typeof entry.compat === 'string' ? entry.compat : null,
    local: false,
  }
}

/** The address of an MRP file for its catalog entry (or the local path when the game is not in the catalog). */
export function mrpFileUrl(file, entry) {
  const base = entry && entry.bundled === false ? MRP_REMOTE_BASE : LOCAL_BASE
  return base + encodeURIComponent(file)
}

/** Labels a library card shows for an MRP game beyond its vendor and size. */
export function mrpBadges(game) {
  return [game.bundled === false ? '需联网' : '', game.compat === 'frozen' ? '可能无法运行' : ''].filter(Boolean)
}

/** The address and catalog size of an MRP file; the size lets the cross-origin download validate the decoded bytes. */
export async function resolveMrpSource(file, fetchImpl = fetch) {
  try {
    const response = await fetchImpl(MRP_CATALOG_URL)
    if (!response.ok) return { url: mrpFileUrl(file), size: 0 }
    const catalog = await response.json()
    const entry = Array.isArray(catalog) ? catalog.find((item) => item && item.file === file) : null
    return { url: mrpFileUrl(file, entry), size: Number(entry?.size) || 0 }
  } catch {
    return { url: mrpFileUrl(file), size: 0 }
  }
}

/** Resolves where to load `file` from by reading the catalog; a game started from a URL has no entry in hand. */
export async function resolveMrpFileUrl(file, fetchImpl = fetch) {
  return (await resolveMrpSource(file, fetchImpl)).url
}
