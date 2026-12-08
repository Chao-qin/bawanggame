// New-version popups and announcements, read from this project's server (GET /api/notices). The admin page publishes
// them; the server keeps a draft for each new GitHub Release.
export const APK_DOWNLOAD_URL = 'https://github.com/Chao-qin/bawanggame/releases/latest/download/xiaochao-bawang.apk'
export const CHECK_INTERVAL_MS = 30 * 60 * 1000
export const MAX_DISMISSED = 50
const FETCH_TIMEOUT_MS = 8000
const TITLE_MAX = 80
const BODY_MAX = 4000
const LINK_TEXT_MAX = 12
const DEFAULT_LINK_TEXT = '查看详情'

/**
 * VITE_NOTICES_URL, with the same rules as VITE_ANALYTICS_URL: a full URL is requested as is, 'off' turns the check
 * off, and unset or empty means this site's own /api/notices. The APK has no server of its own, so there unset means off.
 */
export function resolveNoticesUrl(configured, embedded) {
  const value = String(configured || '').trim()
  if (value === 'off') return ''
  return value || (embedded ? '' : '/api/notices')
}

/** Compares dotted numeric versions ("v1.2.0" == "1.2"); returns <0, 0 or >0. */
export function compareVersions(a, b) {
  const parts = value => String(value).trim().replace(/^v/i, '').split('.').map(part => Number.parseInt(part, 10) || 0)
  const left = parts(a)
  const right = parts(b)
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const diff = (left[i] || 0) - (right[i] || 0)
    if (diff) return diff
  }
  return 0
}

const text = (value, max) => (typeof value === 'string' ? [...value].slice(0, max).join('') : '')
const httpsUrl = value => (typeof value === 'string' && /^https:\/\//i.test(value) ? value : '')
const named = item => item && typeof item === 'object' && typeof item.id === 'string' && item.id && typeof item.title === 'string' && item.title

/** Keeps the well-formed parts of a feed; anything that is not a v1 feed comes back null. */
export function parseFeed(value) {
  if (!value || typeof value !== 'object' || value.v !== 1) return null
  const release = named(value.release) && typeof value.release.version === 'string' && value.release.version
    ? {
      id: value.release.id,
      version: value.release.version,
      title: text(value.release.title, TITLE_MAX),
      body: text(value.release.body, BODY_MAX),
      download_url: httpsUrl(value.release.download_url),
    }
    : null
  const notices = (Array.isArray(value.notices) ? value.notices : []).filter(named).map(item => ({
    id: item.id,
    title: text(item.title, TITLE_MAX),
    body: text(item.body, BODY_MAX),
    url: httpsUrl(item.url),
    link_text: text(item.link_text, LINK_TEXT_MAX).trim(),
    display: item.display === 'banner' ? 'banner' : 'popup',
  }))
  return { release, notices }
}

/** Fetches and parses the feed; rejects on a timeout, an HTTP error or a body that is not a feed. */
export async function fetchNotices(url, fetcher = fetch) {
  // AbortSignal.timeout needs Chrome 103 and has no polyfill; WebViews from Chrome 87 must be served too.
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    const response = await fetcher(url, { cache: 'no-store', signal: controller.signal })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const feed = parseFeed(await response.json())
    if (!feed) throw new Error('Not a notices feed')
    return feed
  } finally { clearTimeout(timer) }
}

const FEED_KEY = 'xiaochao-notices-feed'

/** The last feed this device fetched, or null (none yet, unreadable or blocked storage). */
export function cachedNotices(storage) {
  try { return parseFeed(JSON.parse(storage.getItem(FEED_KEY))) } catch { return null }
}

/**
 * Fetches the feed and caches it. A failed check resolves null and leaves the cache alone, so the last result stays
 * on screen until the next check.
 */
export async function refreshNotices(url, storage, fetcher = fetch) {
  let feed
  try { feed = await fetchNotices(url, fetcher) } catch { return null }
  // Stored in the feed's own shape, so reading it back goes through the same checks.
  try { storage.setItem(FEED_KEY, JSON.stringify({ v: 1, ...feed })) } catch {}
  return feed
}

/**
 * What to show now. In the APK the release pops up only when it is newer than the installed build and offers the
 * APK; in a browser it always pops up (the page itself is already current) and offers the Android app. Popups come
 * one at a time in this order: the release first, then popup announcements in feed order (newest first).
 */
export function selectNotices(feed, { embedded, appVersion, dismissed = [] }) {
  const hidden = new Set(dismissed)
  const popups = []
  const release = feed?.release
  if (release && !hidden.has(release.id)) {
    const download = release.download_url || APK_DOWNLOAD_URL
    if (!embedded) popups.push({ id: release.id, kind: 'release', title: release.title, body: release.body, link: { url: download, text: '下载手机 App' } })
    else if (appVersion && compareVersions(release.version, appVersion) > 0) {
      popups.push({ id: release.id, kind: 'release', title: release.title, body: release.body, link: { url: download, text: '下载新版安装包' } })
    }
  }
  const banners = []
  for (const item of feed?.notices || []) {
    if (hidden.has(item.id)) continue
    if (item.display === 'banner') banners.push(item)
    else popups.push({ id: item.id, kind: 'announcement', title: item.title, body: item.body, link: item.url ? { url: item.url, text: item.link_text || DEFAULT_LINK_TEXT } : null })
  }
  return { popups, banners }
}

/** Adds a dismissed ID, keeping only the most recent MAX_DISMISSED. */
export function rememberDismissed(dismissed, id) {
  return [...dismissed.filter(item => item !== id), id].slice(-MAX_DISMISSED)
}

/** One list from several (oldest first), keeping the most recent MAX_DISMISSED string IDs. */
export function mergeDismissed(...lists) {
  return lists.flat().filter(id => typeof id === 'string' && id).reduce(rememberDismissed, [])
}

// The APK serves this page on a new loopback port each launch, and page storage is per port, so the app keeps the
// closed IDs across launches (apps/mobile/src/host/dismissedNotices.ts): it injects them at start and saves the list
// the page posts after each close.
export function hostDismissed(host) {
  return Array.isArray(host?.dismissedNotices) ? host.dismissedNotices : []
}

export function saveHostDismissed(host, ids) {
  if (typeof host?.send === 'function') host.send('notices.dismissed', { ids })
}
