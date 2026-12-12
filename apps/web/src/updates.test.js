import assert from 'node:assert/strict'
import test from 'node:test'
import { APK_DOWNLOAD_URL, cachedNotices, compareVersions, fetchNotices, hostDismissed, MAX_DISMISSED, mergeDismissed, parseFeed, refreshNotices, rememberDismissed, resolveNoticesUrl, saveHostDismissed, selectNotices } from './updates.js'

const release = { id: 'r1', version: '1.2.0', title: 'v1.2.0 已发布', body: '修复若干问题\n新增公告', download_url: 'https://example.com/xiaochao-bawang-v1.2.0.apk' }
const feed = {
  release,
  notices: [
    { id: 'a', title: '新活动', body: '第一行\n第二行', url: 'https://example.com/a', display: 'popup' },
    { id: 'b', title: '维护', body: '', url: '', display: 'banner' },
    { id: 'c', title: '旧公告', body: '', url: '', display: 'popup' },
  ],
}

test('resolves the notices URL like the analytics endpoint', () => {
  assert.equal(resolveNoticesUrl('https://example.com/api/notices', false), 'https://example.com/api/notices')
  assert.equal(resolveNoticesUrl('https://example.com/api/notices', true), 'https://example.com/api/notices')
  assert.equal(resolveNoticesUrl('off', false), '')
  assert.equal(resolveNoticesUrl('', false), '/api/notices')
  assert.equal(resolveNoticesUrl(undefined, false), '/api/notices')
  // The APK has no server of its own: without a full URL it does not check.
  assert.equal(resolveNoticesUrl('', true), '')
})

test('compares dotted versions numerically and ignores a leading v', () => {
  assert.ok(compareVersions('1.10.0', '1.9.9') > 0)
  assert.ok(compareVersions('v1.2', '1.2.1') < 0)
  assert.equal(compareVersions('v1.2.0', '1.2'), 0)
})

test('parses a v1 feed, dropping malformed items and non-https links', () => {
  const parsed = parseFeed({
    v: 1,
    release: { ...release, download_url: 'http://example.com/x.apk', published_at: '2026-11-28T00:00:00Z' },
    notices: [
      { id: 'a', title: '公告', body: '正文', url: 'javascript:alert(1)', display: 'banner', published_at: '…' },
      { id: 'b', title: '默认弹窗' },
      { title: '缺 id' },
      null,
    ],
  })
  assert.deepEqual(parsed, {
    release: { id: 'r1', version: '1.2.0', title: 'v1.2.0 已发布', body: '修复若干问题\n新增公告', download_url: '' },
    notices: [
      { id: 'a', title: '公告', body: '正文', url: '', link_text: '', display: 'banner' },
      { id: 'b', title: '默认弹窗', body: '', url: '', link_text: '', display: 'popup' },
    ],
  })
  assert.deepEqual(parseFeed({ v: 1, release: null, notices: [] }), { release: null, notices: [] })
  assert.equal(parseFeed([]), null)
  assert.equal(parseFeed({ v: 2, release: null, notices: [] }), null)
})

test('the APK pops up the release only when it is newer than the installed build', () => {
  const older = selectNotices(feed, { embedded: true, appVersion: '1.1.0' })
  assert.deepEqual(older.popups[0], { id: 'r1', kind: 'release', title: release.title, body: release.body, link: { url: release.download_url, text: '下载新版安装包' } })
  assert.equal(selectNotices(feed, { embedded: true, appVersion: '1.2.0' }).popups[0].id, 'a')
  assert.equal(selectNotices(feed, { embedded: true, appVersion: '1.3.0' }).popups[0].id, 'a')
  // Without a download address the latest-release APK link is offered.
  const fallback = selectNotices({ release: { ...release, download_url: '' }, notices: [] }, { embedded: true, appVersion: '1.0.0' })
  assert.equal(fallback.popups[0].link.url, APK_DOWNLOAD_URL)
})

test('a browser pops up the release notes with the Android app download', () => {
  const { popups } = selectNotices(feed, { embedded: false, appVersion: '9.9.9' })
  assert.deepEqual(popups[0], { id: 'r1', kind: 'release', title: release.title, body: release.body, link: { url: release.download_url, text: '下载手机 App' } })
})

test('a notice can rename its detail button, with a trimmed label and a 查看详情 fallback', () => {
  const custom = parseFeed({
    v: 1,
    release: null,
    notices: [
      { id: 'x', title: '活动', url: 'https://example.com/x', link_text: ' 去看看 ' },
      { id: 'y', title: '默认', url: 'https://example.com/y' },
      { id: 'z', title: '超长', url: 'https://example.com/z', link_text: '一二三四五六七八九十一二三四' },
    ],
  })
  const { popups } = selectNotices(custom, { embedded: false, appVersion: '1.0.0' })
  assert.deepEqual(popups.map(item => item.link.text), ['去看看', '查看详情', '一二三四五六七八'])
})

test('queues the release first, then popup announcements in feed order; banners are separate', () => {
  const { popups, banners } = selectNotices(feed, { embedded: false, appVersion: '1.0.0' })
  assert.deepEqual(popups.map(item => item.id), ['r1', 'a', 'c'])
  assert.deepEqual(popups[1].link, { url: 'https://example.com/a', text: '查看详情' })
  assert.equal(popups[2].link, null)
  assert.deepEqual(banners.map(item => item.id), ['b'])
})

test('dismissed notices stay hidden, and only the most recent 50 IDs are kept', () => {
  let dismissed = []
  dismissed = rememberDismissed(dismissed, 'r1')
  dismissed = rememberDismissed(dismissed, 'a')
  const { popups, banners } = selectNotices(feed, { embedded: false, appVersion: '1.0.0', dismissed: rememberDismissed(dismissed, 'b') })
  assert.deepEqual(popups.map(item => item.id), ['c'])
  assert.deepEqual(banners, [])
  for (let i = 0; i < 60; i += 1) dismissed = rememberDismissed(dismissed, `n${i}`)
  assert.equal(dismissed.length, MAX_DISMISSED)
  assert.equal(dismissed.at(-1), 'n59')
  assert.ok(!dismissed.includes('r1'))
  // Dismissing again moves the ID to the end instead of duplicating it.
  assert.deepEqual(rememberDismissed(['x', 'y'], 'x'), ['y', 'x'])
})

test('the announcement list keeps dismissed entries in feed order for later reading', () => {
  const options = { embedded: false, appVersion: '1.2.0', dismissed: ['r1', 'a', 'b'] }
  const { entries, popups, banners } = selectNotices(feed, options)
  assert.deepEqual(entries.map(item => item.id), ['r1', 'a', 'b', 'c'])
  assert.deepEqual(entries[1].link, { url: 'https://example.com/a', text: '查看详情' })
  assert.equal(entries[2].kind, 'announcement')
  assert.deepEqual(popups.map(item => item.id), ['c'])
  assert.deepEqual(banners, [])
  assert.deepEqual(selectNotices(feed, { ...options, embedded: true }).entries.map(item => item.id), ['a', 'b', 'c'])
})

test('in the APK, IDs closed in an earlier launch come from the app and every close is posted back to it', () => {
  // A new launch: the page's storage (a new port) is empty, the app injected what was closed before.
  const sent = []
  const host = { dismissedNotices: ['r1', 'a', 7], send: (type, payload) => sent.push({ type, payload }) }
  const dismissed = mergeDismissed(hostDismissed(host), [])
  assert.deepEqual(dismissed, ['r1', 'a'])
  assert.deepEqual(selectNotices(feed, { embedded: true, appVersion: '1.0.0', dismissed }).popups.map(item => item.id), ['c'])

  const next = rememberDismissed(dismissed, 'c')
  saveHostDismissed(host, next)
  assert.deepEqual(sent, [{ type: 'notices.dismissed', payload: { ids: ['r1', 'a', 'c'] } }])

  // A reload within a launch also has the page's own newer list; both together stay within the bound.
  assert.deepEqual(mergeDismissed(['r1', 'a'], ['a', 'c']), ['r1', 'a', 'c'])
  assert.equal(mergeDismissed(Array.from({ length: 40 }, (_, i) => `h${i}`), Array.from({ length: 40 }, (_, i) => `p${i}`)).length, MAX_DISMISSED)
  // A browser has no app host: nothing injected, nothing posted.
  assert.deepEqual(hostDismissed(undefined), [])
  assert.doesNotThrow(() => saveHostDismissed(undefined, ['c']))
})

test('nothing to show without a feed', () => {
  assert.deepEqual(selectNotices(null, { embedded: true, appVersion: '1.0.0' }), { entries: [], popups: [], banners: [] })
})

test('fetches the feed without caching', async () => {
  const requested = []
  const fetcher = async (url, options) => {
    requested.push([url, options.cache])
    return { ok: true, json: async () => ({ v: 1, release: null, notices: [{ id: 'a', title: '公告', display: 'banner' }] }) }
  }
  assert.deepEqual(await fetchNotices('/api/notices', fetcher), { release: null, notices: [{ id: 'a', title: '公告', body: '', url: '', link_text: '', display: 'banner' }] })
  assert.deepEqual(requested, [['/api/notices', 'no-store']])
})

test('an HTTP error, a non-feed body or a hung request rejects, so the caller keeps its cache', async (t) => {
  await assert.rejects(fetchNotices('/api/notices', async () => ({ ok: false, status: 503 })), /HTTP 503/)
  await assert.rejects(fetchNotices('/api/notices', async () => ({ ok: true, json: async () => '<html>' })), /Not a notices feed/)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const hung = fetchNotices('/api/notices', (url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))))
  t.mock.timers.tick(8000)
  await assert.rejects(hung, /aborted/)
})

function memoryStorage() {
  const values = new Map()
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => { values.set(key, String(value)) } }
}

test('a successful check replaces the cache; a failed one keeps the last result', async () => {
  const storage = memoryStorage()
  assert.equal(cachedNotices(storage), null)
  const ok = async () => ({ ok: true, json: async () => ({ v: 1, release: null, notices: [{ id: 'a', title: '公告' }] }) })
  const first = await refreshNotices('/api/notices', storage, ok)
  assert.equal(first.notices[0].id, 'a')
  assert.deepEqual(cachedNotices(storage), first)
  assert.equal(await refreshNotices('/api/notices', storage, async () => { throw new Error('offline') }), null)
  assert.equal(await refreshNotices('/api/notices', storage, async () => ({ ok: false, status: 502 })), null)
  assert.deepEqual(cachedNotices(storage), first)
  // Blocked storage (private mode) neither throws nor hides the fetched feed.
  const blocked = { getItem() { throw new Error('denied') }, setItem() { throw new Error('denied') } }
  assert.equal(cachedNotices(blocked), null)
  assert.equal((await refreshNotices('/api/notices', blocked, ok)).notices.length, 1)
})
