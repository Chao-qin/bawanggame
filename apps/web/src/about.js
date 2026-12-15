// "Check for updates" without inventing a version: the answer comes from the same notices feed the app already reads.
import { compareVersions, fetchNotices, resolveNoticesUrl } from './updates.js'

export function decideUpdate(feed, appVersion) {
  const release = feed?.release
  if (!release?.version) return { state: 'none' }
  if (compareVersions(release.version, appVersion) > 0) {
    return { state: 'available', version: release.version, url: release.download_url || '' }
  }
  return { state: 'latest', version: appVersion }
}

/**
 * A browser always runs the page it just loaded, so it only reports whether a newer Android build exists. In the
 * shell there is no feed of its own; say so instead of pretending the check passed.
 */
export async function checkUpdate({ embedded = false, configured = '', appVersion = '', fetcher = fetch } = {}) {
  const url = resolveNoticesUrl(configured, embedded)
  if (!url) return { state: 'unavailable' }
  try {
    return decideUpdate(await fetchNotices(url, fetcher), appVersion)
  } catch {
    return { state: 'offline' }
  }
}

/** The build stamp is injected at build time; local dev builds have none. */
export function buildText(stamp) {
  return typeof stamp === 'string' && stamp.trim() ? stamp.trim() : '本地开发版'
}