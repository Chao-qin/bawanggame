import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createShareCode, ShareLinkStore } from '../src/shares/share-store.js'

const codeShape = /^[0-9A-HJKMNP-TV-Z]{7}$/
const routeOne = '/play/j2me/a.jar?src=jar'
const routeTwo = '/play/j2me/b.jar?src=store&id=12'

describe('ShareLinkStore', () => {
  let directory: string

  beforeEach(async () => { directory = await mkdtemp(join(tmpdir(), 'bawang-shares-')) })
  afterEach(async () => { await rm(directory, { recursive: true, force: true }) })

  it('starts empty without creating files and persists links for the next process', async () => {
    const nested = join(directory, 'nested')
    const store = new ShareLinkStore(nested)
    expect(await store.resolve('ABCDEFG')).toBeUndefined()
    await expect(readdir(nested)).rejects.toMatchObject({ code: 'ENOENT' })

    const link = await store.create(routeOne)
    expect(link.code).toMatch(codeShape)
    expect(link.route).toBe(routeOne)
    expect(await readdir(nested)).toEqual(['share-links.json'])
    expect(await new ShareLinkStore(nested).resolve(link.code)).toEqual(link)
  })

  it('reuses the code of an already shared route and keeps codes unique', async () => {
    const store = new ShareLinkStore(directory)
    const first = await store.create(routeOne)
    const again = await store.create(routeOne)
    const second = await store.create(routeTwo)
    expect(again).toEqual(first)
    expect(second.code).not.toBe(first.code)
    expect(await store.resolve(first.code.toLowerCase())).toEqual(first)
    expect(await store.resolve('not-a-code')).toBeUndefined()
  })

  it('finds the code of a route without creating one', async () => {
    const store = new ShareLinkStore(directory)
    expect(await store.find(routeOne)).toBeUndefined()
    const link = await store.create(routeOne)
    expect(await store.find(routeOne)).toEqual(link)
    expect(await store.find(routeTwo)).toBeUndefined()
  })

  it('evicts the oldest links when the cap is reached', async () => {
    const store = new ShareLinkStore(directory, 2)
    const first = await store.create(routeOne)
    const second = await store.create(routeTwo)
    const third = await store.create('/play/j2me/c.jar?src=jar')
    expect(await store.resolve(first.code)).toBeUndefined()
    expect(await store.resolve(second.code)).toEqual(second)
    expect(await store.resolve(third.code)).toEqual(third)
    expect(JSON.parse(await readFile(join(directory, 'share-links.json'), 'utf8'))).toHaveLength(2)
  })

  it('skips one edited or legacy entry instead of disabling every link', async () => {
    const valid = { code: 'ABCDEFG', route: routeOne, created_at: '2026-01-01T00:00:00.000Z' }
    await writeFile(join(directory, 'share-links.json'), JSON.stringify([valid, { code: 'bad', route: '/nope', created_at: 'x' }]))
    const store = new ShareLinkStore(directory)
    expect(await store.resolve(valid.code)).toEqual(valid)
    await store.create(routeTwo)
    expect(JSON.parse(await readFile(join(directory, 'share-links.json'), 'utf8'))).toHaveLength(2)
  })

  it('refuses a damaged file instead of replacing it', async () => {
    await writeFile(join(directory, 'share-links.json'), '{ not json')
    const store = new ShareLinkStore(directory)
    await expect(store.resolve('ABCDEFG')).rejects.toThrow()
    await expect(store.create(routeOne)).rejects.toThrow()
    expect(await readFile(join(directory, 'share-links.json'), 'utf8')).toBe('{ not json')
  })

  it('generates unambiguous seven-character codes', () => {
    for (let index = 0; index < 100; index += 1) expect(createShareCode()).toMatch(codeShape)
  })
})
