import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { compareVersions, createNotice, editNotice, NoticeInputError, normalizeVersion, publicFeed } from '../src/notices/notice.js'
import { NoticeStore } from '../src/notices/notice-store.js'

const now = new Date('2026-11-28T00:00:00.000Z')

describe('NoticeStore', () => {
  let directory: string

  beforeEach(async () => { directory = await mkdtemp(join(tmpdir(), 'bawang-notices-')) })
  afterEach(async () => { await rm(directory, { recursive: true, force: true }) })

  it('starts empty without creating files, persists changes atomically and reloads them', async () => {
    const store = new NoticeStore(join(directory, 'nested'))
    expect(await store.list()).toEqual([])
    await expect(readdir(join(directory, 'nested'))).rejects.toMatchObject({ code: 'ENOENT' })

    const notice = createNotice({ kind: 'announcement', title: '维护通知', body: '今晚维护' }, now)
    await store.mutate(notices => { notices.push(notice) })
    expect(await readdir(join(directory, 'nested'))).toEqual(['notices.json'])
    expect(await new NoticeStore(join(directory, 'nested')).list()).toEqual([notice])
  })

  it('writes nothing when the change throws and hands out copies', async () => {
    const store = new NoticeStore(directory)
    await store.mutate(notices => { notices.push(createNotice({ kind: 'announcement', title: 'A' }, now)) })
    await expect(store.mutate(notices => { notices.length = 0; throw new Error('rejected') })).rejects.toThrow('rejected')
    const listed = await store.list()
    expect(listed).toHaveLength(1)
    listed[0].title = 'changed outside'
    expect((await store.list())[0].title).toBe('A')
    expect(JSON.parse(await readFile(join(directory, 'notices.json'), 'utf8'))).toHaveLength(1)
  })

  it('refuses a damaged file instead of overwriting it', async () => {
    await writeFile(join(directory, 'notices.json'), '{ not json')
    const store = new NoticeStore(directory)
    await expect(store.list()).rejects.toThrow()
    await expect(store.mutate(notices => { notices.push(createNotice({ kind: 'announcement', title: 'A' }, now)) })).rejects.toThrow()
    expect(await readFile(join(directory, 'notices.json'), 'utf8')).toBe('{ not json')
  })
})

describe('notice input', () => {
  it('validates kind-specific fields and limits', () => {
    const invalid = (input: unknown) => { try { createNotice(input, now) } catch (error) { return (error as NoticeInputError).field } }
    expect(invalid({ kind: 'other', title: 'A' })).toBe('kind')
    expect(invalid({ kind: 'release', title: 'A' })).toBe('version')
    expect(invalid({ kind: 'release', version: '1.0.0-beta', title: 'A' })).toBe('version')
    expect(invalid({ kind: 'announcement', title: '' })).toBe('title')
    expect(invalid({ kind: 'announcement', title: '字'.repeat(81) })).toBe('title')
    expect(invalid({ kind: 'announcement', title: 'A', body: 'x'.repeat(4001) })).toBe('body')
    expect(invalid({ kind: 'announcement', title: 'A', url: 'http://example.com' })).toBe('url')
    expect(invalid({ kind: 'announcement', title: 'A', download_url: 'https://example.com/a.apk' })).toBe('download_url')
    expect(invalid({ kind: 'release', version: '1.0.0', title: 'A', url: 'https://example.com' })).toBe('url')
    expect(invalid({ kind: 'announcement', title: 'A', link_text: '字'.repeat(9) })).toBe('link_text')
    expect(invalid({ kind: 'release', version: '1.0.0', title: 'A', link_text: '去看看' })).toBe('link_text')
    expect(invalid({ kind: 'release', version: '1.0.0', title: 'A', display: 'banner' })).toBe('display')
    expect(invalid({ kind: 'announcement', title: 'A', start: 'soon' })).toBe('start')
    expect(invalid({ kind: 'announcement', title: 'A', start: '2026-12-02T00:00:00Z', end: '2026-12-01T00:00:00Z' })).toBe('end')

    const release = createNotice({ kind: 'release', version: 'v1.2.0', title: ' v1.2.0 已发布 ', body: '第一行\n第二行', status: 'published' }, now)
    expect(release).toMatchObject({ kind: 'release', version: '1.2.0', title: 'v1.2.0 已发布', body: '第一行\n第二行', display: 'popup', status: 'draft', created_at: now.toISOString() })
  })

  it('edits only the editable fields and clears optional ones with empty values', () => {
    const notice = createNotice({ kind: 'announcement', title: 'A', url: 'https://example.com', start: '2026-12-01T08:00:00+08:00' }, now)
    expect(notice.start).toBe('2026-12-01T00:00:00.000Z')
    const later = new Date('2026-11-29T00:00:00.000Z')
    const edited = editNotice(notice, { title: 'B', url: '', start: null, display: 'banner', status: 'published', kind: 'release' }, later)
    expect(edited).toMatchObject({ id: notice.id, kind: 'announcement', status: 'draft', title: 'B', display: 'banner', updated_at: later.toISOString() })
    expect(edited).not.toHaveProperty('url')
    expect(edited).not.toHaveProperty('start')
  })

  it('carries an announcement button label into the public feed and drops it when cleared', () => {
    const notice = createNotice({ kind: 'announcement', title: 'A', url: 'https://example.com', link_text: ' 去看看 ' }, now)
    expect(notice.link_text).toBe('去看看')
    expect(createNotice({ kind: 'announcement', title: 'A', link_text: '字'.repeat(8) }, now).link_text).toHaveLength(8)
    const [entry] = publicFeed([{ ...notice, status: 'published', published_at: now.toISOString() }], now).notices
    expect(entry.link_text).toBe('去看看')
    expect(publicFeed([{ ...editNotice(notice, { link_text: '' }, now), status: 'published', published_at: now.toISOString() }], now).notices[0].link_text).toBeUndefined()
    expect(editNotice(notice, { link_text: '   ' }, now)).not.toHaveProperty('link_text')
  })

  it('compares versions numerically', () => {
    expect(normalizeVersion('v1.10.0')).toBe('1.10.0')
    expect(compareVersions('1.10.0', '1.9.9')).toBeGreaterThan(0)
    expect(compareVersions('1.2', '1.2.0')).toBe(0)
    expect(compareVersions('1.2.0', '1.2.1')).toBeLessThan(0)
  })
})
