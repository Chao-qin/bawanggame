import { randomUUID } from 'node:crypto'
import { BODY_MAX, httpsUrl, normalizeVersion, truncate } from './notice.js'
import type { Notice } from './notice.js'
import type { NoticeStore } from './notice-store.js'

export const LATEST_RELEASE_URL = 'https://api.github.com/repos/Chao-qin/bawanggame/releases/latest'
const FIRST_DELAY = 30_000
const INTERVAL = 10 * 60_000
const TIMEOUT = 10_000

interface GitHubRelease {
  tag_name?: unknown
  body?: unknown
  html_url?: unknown
  assets?: Array<{ name?: unknown; browser_download_url?: unknown }>
}

export interface SyncResult { created: string[]; last_error: string | null }

/**
 * Turns the latest GitHub Release into a draft `release` notice once. An existing notice for the same version is
 * never touched, so whatever the admin edited stays.
 */
export class ReleaseSync {
  lastSyncAt: string | null = null
  lastError: string | null = null
  private flight?: Promise<SyncResult>
  private timers: ReturnType<typeof setTimeout>[] = []

  constructor(
    private readonly store: NoticeStore,
    private readonly fetcher: typeof fetch = (...args) => fetch(...args),
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** One sync at a time; a request while one runs shares its result. */
  run(): Promise<SyncResult> {
    return this.flight ??= this.attempt().finally(() => { this.flight = undefined })
  }

  private async attempt(): Promise<SyncResult> {
    let created: string[] = []
    try {
      created = await this.sync()
      this.lastError = null
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error)
      process.stderr.write(`GitHub release sync failed; retrying next cycle: ${this.lastError}\n`)
    }
    this.lastSyncAt = this.now().toISOString()
    return { created, last_error: this.lastError }
  }

  private async sync(): Promise<string[]> {
    const response = await this.fetcher(LATEST_RELEASE_URL, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'release-notices-sync' },
      signal: AbortSignal.timeout(TIMEOUT),
    })
    // No release published yet.
    if (response.status === 404) return []
    if (!response.ok) throw new Error(`release server responded ${response.status}`)
    const release = await response.json() as GitHubRelease
    const tag = typeof release.tag_name === 'string' ? release.tag_name : ''
    const version = normalizeVersion(tag)
    if (!version) throw new Error(`Unrecognized release tag: ${tag.slice(0, 40)}`)
    if ((await this.store.list()).some(notice => notice.kind === 'release' && notice.version === version)) return []
    const asset = release.assets?.find(item => item.name === `xiaochao-bawang-${tag}.apk`)
    const downloadUrl = httpsUrl(asset?.browser_download_url) ?? httpsUrl(release.html_url)
    const stamp = this.now().toISOString()
    const draft: Notice = {
      id: randomUUID(), kind: 'release', title: `v${version} 已发布`,
      body: truncate(typeof release.body === 'string' ? release.body : '', BODY_MAX),
      version, ...(downloadUrl ? { download_url: downloadUrl } : {}),
      display: 'popup', status: 'draft', created_at: stamp, updated_at: stamp,
    }
    return this.store.mutate(notices => {
      // Re-checked under the store's lock: an admin may have created this version meanwhile.
      if (notices.some(notice => notice.kind === 'release' && notice.version === version)) return []
      notices.push(draft)
      return [version]
    })
  }

  start() {
    if (this.timers.length) return
    const run = () => { void this.run() }
    const first = setTimeout(() => {
      run()
      const repeat = setInterval(run, INTERVAL)
      repeat.unref()
      this.timers.push(repeat)
    }, FIRST_DELAY)
    first.unref()
    this.timers.push(first)
  }

  async stop() {
    for (const timer of this.timers.splice(0)) clearTimeout(timer)
    await this.flight
  }
}
