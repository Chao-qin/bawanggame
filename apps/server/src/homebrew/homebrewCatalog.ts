// Homebrew Hub (hh3.gbdev.io) catalogue and ROM helpers. The server proxy and the Android web host share these pure
// functions so both answer the same catalogue shape and validate downloads identically.

export const HOMEBREW_DEFAULT_BASE = 'https://hh3.gbdev.io'
export const HOMEBREW_MAX_BYTES = 32 * 1024 * 1024
export const HOMEBREW_PLATFORMS = ['NES', 'GB', 'GBC', 'GBA'] as const
export type HomebrewPlatform = (typeof HOMEBREW_PLATFORMS)[number]
export type LibretroSystem = 'nes' | 'gb' | 'gbc' | 'gba'

const ALLOWED_BASEPATHS = new Set(['database-nes', 'database-gb', 'database-gba'])
const ROM_EXTENSIONS = new Set(['nes', 'gb', 'gbc', 'gba'])
const SLUG = /^[a-z0-9][a-z0-9._-]{0,120}$/i

export type HomebrewCatalogQuery = { platform: HomebrewPlatform; page: number; query: string }

export type HomebrewFile = {
  filename: string
  playable: boolean
  default?: boolean
  version?: string
  date?: string
  description?: string
}

export type HomebrewGame = {
  id: string
  code: string
  slug: string
  name: string
  title: string
  platform: HomebrewPlatform
  system: LibretroSystem
  core: string
  developer: string
  description: string
  license: string
  commercial: boolean
  date: string
  file: string
  files: HomebrewFile[]
  coverUrl: string | null
  sourceUrl: string
  source: 'homebrew-hub'
}

export type HomebrewCatalogPage = {
  source: string
  siteUrl: string
  page: number
  pages: number
  total: number | null
  games: HomebrewGame[]
}

export type HomebrewEntry = {
  slug: string
  title: string
  platform: HomebrewPlatform
  basepath: string
  developer: string
  description: string
  license: string
  commercial: boolean
  date: string
  files: HomebrewFile[]
  baseUrl: string
}

export type HomebrewDownloadSpec = HomebrewEntry & {
  file: string
  basename: string
  system: LibretroSystem
  core: string
  name: string
  url: string
}

export function homebrewPlatform(value: unknown): HomebrewPlatform | null {
  const platform = String(value ?? '').trim().toUpperCase()
  return (HOMEBREW_PLATFORMS as readonly string[]).includes(platform) ? platform as HomebrewPlatform : null
}

export function homebrewPage(value: unknown) {
  const parsed = Number.parseInt(String(value ?? '1'), 10)
  return Number.isFinite(parsed) ? Math.max(1, Math.min(10_000, parsed)) : 1
}

/** The query the client sends (`platform`, `page`, `query`); the upstream title search is built from it. */
export function homebrewCatalogQuery(params: URLSearchParams | { platform?: unknown; page?: unknown; query?: unknown }): HomebrewCatalogQuery | null {
  const read = (name: string) => params instanceof URLSearchParams ? (params.get(name) ?? '') : String((params as Record<string, unknown>)[name] ?? '')
  const platform = homebrewPlatform(read('platform'))
  if (!platform) return null
  return { platform, page: homebrewPage(read('page')), query: read('query').trim().slice(0, 100) }
}

export function homebrewCatalogUrl(base: string, query: HomebrewCatalogQuery) {
  const root = base.replace(/\/+$/, '')
  const params = new URLSearchParams({ platform: query.platform, page: String(query.page) })
  if (query.query) params.set('q', query.query)
  return new URL(`${root}/api/search?${params.toString()}`)
}

export function homebrewEntryUrl(base: string, slug: string) {
  return new URL(`${base.replace(/\/+$/, '')}/api/entry/${encodeURIComponent(slug)}.json`)
}

export function safeHomebrewSlug(value: unknown): string | null {
  const slug = String(value ?? '').trim()
  if (!SLUG.test(slug) || slug.includes('..')) return null
  return slug
}

/** Relative file paths inside an entry can have a `files/` folder but must never climb out of the entry. */
export function safeHomebrewFile(value: unknown): string | null {
  const file = String(value ?? '').trim()
  if (!file || file.length > 240 || file.startsWith('/') || file.includes('\\') || /[\u0000-\u001f]/.test(file)) return null
  const parts = file.split('/')
  if (parts.some((part) => !part || part === '.' || part === '..' || part.length > 120)) return null
  if (!ROM_EXTENSIONS.has(romExtension(file))) return null
  return file
}

export function romExtension(filename: string) {
  const match = /\.([A-Za-z0-9]+)$/.exec(String(filename || ''))
  return match ? match[1].toLowerCase() : ''
}

export function romBasename(file: string) {
  return String(file || '').split('/').pop() || ''
}

export function romSystemFromFile(filename: string): LibretroSystem | null {
  const extension = romExtension(filename)
  if (extension === 'nes' || extension === 'fds' || extension === 'unf') return 'nes'
  if (extension === 'gb') return 'gb'
  if (extension === 'gbc') return 'gbc'
  if (extension === 'gba') return 'gba'
  return null
}

export function romCoreForSystem(system: LibretroSystem) {
  return system === 'nes' ? 'fceumm' : 'mgba'
}

export function fileAllowedForPlatform(platform: HomebrewPlatform, file: string) {
  const extension = romExtension(file)
  if (platform === 'NES') return extension === 'nes'
  if (platform === 'GBA') return extension === 'gba'
  return extension === 'gb' || extension === 'gbc'
}

export function romHeaderSize(system: LibretroSystem) {
  if (system === 'nes') return 4
  if (system === 'gba') return 12
  return 0x108
}

/** Checks the fixed cartridge header bytes the bundled cores require; text/HTML error pages never pass. */
export function validRomHeader(bytes: Uint8Array | number[], system: LibretroSystem) {
  const data = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes)
  if (system === 'nes') return data.length >= 4 && data[0] === 0x4e && data[1] === 0x45 && data[2] === 0x53 && data[3] === 0x1a
  if (system === 'gba') return data.length >= 12 && data[4] === 0x24 && data[5] === 0xff && data[6] === 0xae && data[7] === 0x51
  return data.length >= 0x108 && data[0x104] === 0xce && data[0x105] === 0xed && data[0x106] === 0x66 && data[0x107] === 0x66
}

function text(value: unknown, max = 300) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function developerText(value: unknown) {
  if (typeof value === 'string') return value.trim().slice(0, 80)
  if (Array.isArray(value)) {
    return value.map((item) => typeof item === 'string' ? item : (item && typeof item === 'object' && typeof (item as { name?: unknown }).name === 'string') ? (item as { name: string }).name : '').filter(Boolean).join('、').slice(0, 80)
  }
  if (value && typeof value === 'object' && typeof (value as { name?: unknown }).name === 'string') return (value as { name: string }).name.trim().slice(0, 80)
  return ''
}

function licenseText(raw: Record<string, unknown>) {
  for (const value of [raw.gameLicense, raw.license]) {
    if (typeof value === 'string' && value.trim()) return value.trim().slice(0, 120)
    if (value && typeof value === 'object') {
      const name = (value as { name?: unknown }).name
      if (typeof name === 'string' && name.trim()) return name.trim().slice(0, 120)
      try { return JSON.stringify(value).slice(0, 120) } catch { /* ignore */ }
    }
  }
  return ''
}

function normalizeFiles(raw: Record<string, unknown>, platform: HomebrewPlatform): HomebrewFile[] {
  if (!Array.isArray(raw.files)) return []
  const files: HomebrewFile[] = []
  for (const item of raw.files) {
    if (!item || typeof item !== 'object') continue
    const value = item as Record<string, unknown>
    const filename = safeHomebrewFile(value.filename)
    if (!filename || value.playable !== true || !fileAllowedForPlatform(platform, filename)) continue
    files.push({
      filename,
      playable: true,
      default: value.default === true || undefined,
      version: text(value.version, 40) || undefined,
      date: text(value.date, 40) || undefined,
      description: text(value.description, 200) || undefined,
    })
  }
  return files
}

export function homebrewAssetUrl(base: string, basepath: string, slug: string, relative: string) {
  if (!ALLOWED_BASEPATHS.has(basepath) || !safeHomebrewSlug(slug)) return null
  const clean = String(relative || '').trim()
  if (!clean || clean.startsWith('/') || clean.includes('\\') || /[\u0000-\u001f]/.test(clean)) return null
  const parts = clean.split('/')
  if (parts.some((part) => !part || part === '.' || part === '..' || part.length > 120)) return null
  return `${base.replace(/\/+$/, '')}/static/${basepath}/entries/${encodeURIComponent(slug)}/${parts.map(encodeURIComponent).join('/')}`
}

function normalizeGame(raw: unknown, base: string): HomebrewGame | null {
  if (!raw || typeof raw !== 'object') return null
  const entry = raw as Record<string, unknown>
  const slug = safeHomebrewSlug(entry.slug)
  const platform = homebrewPlatform(entry.platform)
  if (!slug || !platform) return null
  const files = normalizeFiles(entry, platform)
  if (!files.length) return null
  const chosen = files.find((file) => file.default) || files[0]
  const system = romSystemFromFile(chosen.filename)
  if (!system) return null
  const title = text(entry.title, 120) || slug
  const basepath = typeof entry.basepath === 'string' ? entry.basepath : ''
  const screenshots = Array.isArray(entry.screenshots) ? entry.screenshots : []
  const firstShot = screenshots.find((shot) => typeof shot === 'string' && shot.trim())
  const coverUrl = firstShot ? homebrewAssetUrl(base, basepath, slug, firstShot) : null
  const root = base.replace(/\/+$/, '')
  return {
    id: slug,
    code: slug,
    slug,
    name: title,
    title,
    platform,
    system,
    core: romCoreForSystem(system),
    developer: developerText(entry.developer),
    description: text(entry.description, 600),
    license: licenseText(entry),
    commercial: entry.commercial === true,
    date: text(entry.date, 40),
    file: chosen.filename,
    files,
    coverUrl,
    sourceUrl: `${root}/api/entry/${encodeURIComponent(slug)}.json`,
    source: 'homebrew-hub',
  }
}

export function parseHomebrewCatalog(json: unknown, query: HomebrewCatalogQuery, base: string): HomebrewCatalogPage {
  const body = json && typeof json === 'object' ? json as Record<string, unknown> : {}
  const entries = Array.isArray(body.entries) ? body.entries : []
  const games = entries.map((entry) => normalizeGame(entry, base)).filter((game): game is HomebrewGame => Boolean(game))
  const filtered = games.length !== entries.length
  const page = Number(body.page_current) || query.page
  const pages = Math.max(1, Number(body.page_total) || 1)
  return {
    source: base,
    siteUrl: base,
    page,
    pages,
    // When entries without a downloadable ROM were dropped, the upstream total no longer describes this list.
    total: filtered ? null : Number(body.results) || games.length,
    games,
  }
}

export function parseHomebrewEntry(json: unknown, slugValue: unknown, base: string): HomebrewEntry | null {
  if (!json || typeof json !== 'object') return null
  const raw = json as Record<string, unknown>
  const slug = safeHomebrewSlug(slugValue)
  if (!slug || safeHomebrewSlug(raw.slug) !== slug) return null
  const platform = homebrewPlatform(raw.platform)
  const basepath = typeof raw.basepath === 'string' ? raw.basepath : ''
  if (!platform || !ALLOWED_BASEPATHS.has(basepath)) return null
  const files = normalizeFiles(raw, platform)
  return {
    slug,
    title: text(raw.title, 120) || slug,
    platform,
    basepath,
    developer: developerText(raw.developer),
    description: text(raw.description, 600),
    license: licenseText(raw),
    commercial: raw.commercial === true,
    date: text(raw.date, 40),
    files,
    baseUrl: base.replace(/\/+$/, ''),
  }
}

/** Resolves a download query against the entry itself: the file must be listed playable and match its platform. */
export function homebrewDownloadSpec(entry: HomebrewEntry, fileValue: unknown): HomebrewDownloadSpec | null {
  const file = safeHomebrewFile(fileValue)
  if (!file) return null
  const listed = entry.files.find((item) => item.filename === file && item.playable)
  if (!listed) return null
  const system = romSystemFromFile(file)
  if (!system) return null
  return {
    ...entry,
    file,
    basename: romBasename(file),
    system,
    core: romCoreForSystem(system),
    name: entry.title,
    url: homebrewAssetUrl(entry.baseUrl, entry.basepath, entry.slug, file) || '',
  }
}
