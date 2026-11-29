import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NoticeStore } from '../src/notices/notice-store.js'
import { LATEST_RELEASE_URL, ReleaseSync } from '../src/notices/release-sync.js'

const clock = () => new Date('2026-11-28T08:00:00.000Z')
const release = (tag: string, extra: Record<string, unknown> = {}) => ({
  tag_name: tag,
  body: '修复若干问题\n新增公告',
  html_url: `https://github.com/Chao-qin/bawanggame/releases/tag/${tag}`,
  assets: [
    { name: 'xiaochao-bawang.apk', browser_download_url: 'https://github.com/Chao-qin/bawanggame/releases/download/x/xiaochao-bawang.apk' },
    { name: `xiaochao-bawang-${tag}.apk`, browser_download_url: `https://github.com/Chao-qin/bawanggame/releases/download/${tag}/xiaochao-bawang-${tag}.apk` },
  ],
  ...extra,
})
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } })

describe('ReleaseSync', () => {
  let directory: string
  let store: NoticeStore

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'bawang-release-sync-'))
    store = new NoticeStore(directory)
  })
  afterEach(async () => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    await rm(directory, { recursive: true, force: true })
  })

  it('creates one draft per new tag with the versioned APK and never overwrites it', async () => {
    const fetcher = vi.fn(async () => json(release('v1.1.0')))
    const sync = new ReleaseSync(store, fetcher, clock)

    expect(await sync.run()).toEqual({ created: ['1.1.0'], last_error: null })
    expect(fetcher).toHaveBeenCalledWith(LATEST_RELEASE_URL, expect.objectContaining({
      headers: expect.objectContaining({ Accept: 'application/vnd.github+json', 'User-Agent': expect.any(String) }),
      signal: expect.any(AbortSignal),
    }))
    const [draft] = await store.list()
    expect(draft).toMatchObject({
      kind: 'release', version: '1.1.0', title: 'v1.1.0 已发布', body: '修复若干问题\n新增公告', display: 'popup', status: 'draft',
      download_url: 'https://github.com/Chao-qin/bawanggame/releases/download/v1.1.0/xiaochao-bawang-v1.1.0.apk',
      created_at: '2026-11-28T08:00:00.000Z',
    })
    expect(sync.lastSyncAt).toBe('2026-11-28T08:00:00.000Z')

    // The admin edits and publishes; later syncs of the same tag leave it alone.
    await store.mutate(notices => { Object.assign(notices[0], { body: '管理员写的说明', status: 'published' }) })
    expect(await sync.run()).toEqual({ created: [], last_error: null })
    expect(await store.list()).toEqual([expect.objectContaining({ id: draft.id, body: '管理员写的说明', status: 'published' })])

    fetcher.mockImplementation(async () => json(release('v1.2.0', { body: 'x'.repeat(5000), assets: [] })))
    expect(await sync.run()).toEqual({ created: ['1.2.0'], last_error: null })
    const newer = (await store.list())[1]
    expect(newer.body).toHaveLength(4000)
    // No versioned asset: fall back to the release page.
    expect(newer.download_url).toBe('https://github.com/Chao-qin/bawanggame/releases/tag/v1.2.0')
  })

  it('treats 404 as no release yet and records other failures without throwing', async () => {
    const fetcher = vi.fn(async () => new Response('Not Found', { status: 404 }))
    const sync = new ReleaseSync(store, fetcher, clock)
    vi.spyOn(process.stderr, 'write').mockReturnValue(true)
    expect(await sync.run()).toEqual({ created: [], last_error: null })
    expect(await store.list()).toEqual([])

    fetcher.mockImplementation(async () => new Response('rate limited', { status: 403 }))
    expect(await sync.run()).toEqual({ created: [], last_error: 'release server responded 403' })
    expect(sync.lastError).toBe('release server responded 403')

    fetcher.mockImplementation(async () => { throw new TypeError('fetch failed') })
    expect((await sync.run()).last_error).toBe('fetch failed')

    fetcher.mockImplementation(async () => json(release('nightly')))
    expect((await sync.run()).last_error).toMatch(/Unrecognized release tag/)

    // A later success clears the error.
    fetcher.mockImplementation(async () => json(release('v1.0.0')))
    expect(await sync.run()).toEqual({ created: ['1.0.0'], last_error: null })
    expect(sync.lastError).toBeNull()
  })

  it('shares one request between overlapping runs', async () => {
    let answer!: (response: Response) => void
    const fetcher = vi.fn(() => new Promise<Response>(resolve => { answer = resolve }))
    const sync = new ReleaseSync(store, fetcher, clock)
    const first = sync.run()
    const second = sync.run()
    await vi.waitFor(() => expect(answer).toBeTypeOf('function'))
    answer(json(release('v1.1.0')))
    expect(await first).toEqual(await second)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(await store.list()).toHaveLength(1)
  })

  it('first syncs 30 seconds after start, then every 10 minutes, and stops cleanly', async () => {
    vi.useFakeTimers()
    const fetcher = vi.fn(async () => new Response('', { status: 404 }))
    const sync = new ReleaseSync(store, fetcher, clock)
    sync.start()
    sync.start()
    await vi.advanceTimersByTimeAsync(29_999)
    expect(fetcher).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(fetcher).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(fetcher).toHaveBeenCalledTimes(2)
    await sync.stop()
    await vi.advanceTimersByTimeAsync(60 * 60_000)
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
})
