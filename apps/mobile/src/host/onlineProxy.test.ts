import { handleOnlineRequest, type OnlineDeps } from './onlineProxy'

type Page = { status?: number; body?: string; url?: string; bytes?: number[] }

function responseOf(page: Page): Response {
  const status = page.status ?? 200
  const bytes = page.bytes ?? []
  return {
    ok: status >= 200 && status < 300,
    status,
    url: page.url ?? '',
    headers: { get: () => null },
    text: async () => page.body ?? '',
    blob: async () => ({ size: bytes.length, bytes }) as unknown as Blob,
  } as unknown as Response
}

function deps(pages: Record<string, Page>, download: { status: number; bytes: number; head: number[] } = { status: 200, bytes: 3, head: [] }) {
  const written: Record<string, number[]> = {}
  const unlinked: string[] = []
  const requested: string[] = []
  const value: OnlineDeps = {
    webRoot: '/data/web',
    fetch: async (input) => {
      requested.push(input)
      const page = pages[input]
      if (!page) throw new Error(`unexpected request ${input}`)
      return responseOf(page)
    },
    blobToBase64: async (blob) => JSON.stringify((blob as unknown as { bytes: number[] }).bytes),
    files: {
      mkdir: async () => {},
      writeBase64: async (path, data) => { written[path] = JSON.parse(data) },
      download: async (_url, path) => { written[path] = download.head; return { status: download.status, bytes: download.bytes } },
      head: async (path, length) => (written[path] ?? []).slice(0, length),
      unlink: async (path) => { unlinked.push(path) },
    },
  }
  return { value, written, unlinked, requested }
}

const CATALOG = '<div id="results"><a href="game.php?id=12">仙剑</a> (3) 共 2 页 40 条</div>\n<script>'
const DETAIL = '<div class="results"><h2>仙剑</h2></div><a href="download.php?id=12&amp;xid=3">下载</a>'

describe('handleOnlineRequest', () => {
  it('looks up the first screenshot without downloading a game', async () => {
    const { value, requested, written } = deps({
      'https://java.52emu.cn/game.php?id=12': { body: '<div class="shots"><img src="http://images.7723.cn/first.jpg"><img src="/second.jpg"></div>' },
    })
    expect(await handleOnlineRequest('/__52java/screenshot?id=12', value)).toEqual({
      status: 200, body: { iconUrl: 'https://images.7723.cn/first.jpg' },
    })
    expect(await handleOnlineRequest('/__52java/screenshot?id=13', value)).toEqual({ status: 200, body: { iconUrl: null } })
    expect(requested).toEqual(['https://java.52emu.cn/game.php?id=12', 'https://java.52emu.cn/game.php?id=13'])
    expect(written).toEqual({})
  })

  it('answers the 52java catalog with the desktop proxy JSON shape', async () => {
    const { value } = deps({ 'https://java.52emu.cn/index.php?q=all&p=2': { body: CATALOG } })
    const result = await handleOnlineRequest('/__52java/catalog?page=2', value)
    expect(result).toEqual({
      status: 200,
      body: { source: 'https://java.52emu.cn', siteUrl: 'https://java.52emu.cn', games: [{ id: '12', name: '仙剑', plays: 3 }], page: 2, pages: 2, total: 40 },
    })
  })

  it('saves a 52java jar after the redirect and returns its local URL', async () => {
    const { value, written } = deps({
      'https://java.52emu.cn/game.php?id=12': { body: DETAIL },
      'https://java.52emu.cn/download.php?id=12&xid=3': { url: 'http://d2.52emu.cn/a.jar', bytes: [0x50, 0x4b, 0x03, 0x04, 1] },
    })
    const result = await handleOnlineRequest('/__52java/download?id=12', value)
    expect(result).toEqual({ status: 200, file: '/__downloads/java-12.jar', body: { name: '仙剑.jar' } })
    expect(written['/data/web/__downloads/java-12.jar']).toEqual([0x50, 0x4b, 0x03, 0x04, 1])
  })

  it('refuses a redirect off the 52emu hosts and a download that is not a jar', async () => {
    const offsite = deps({
      'https://java.52emu.cn/game.php?id=12': { body: DETAIL },
      'https://java.52emu.cn/download.php?id=12&xid=3': { url: 'https://evil.example/a.jar', bytes: [0x50, 0x4b, 0x03, 0x04] },
    })
    expect((await handleOnlineRequest('/__52java/download?id=12', offsite.value)).status).toBe(502)

    const html = deps({
      'https://java.52emu.cn/game.php?id=12': { body: DETAIL },
      'https://java.52emu.cn/download.php?id=12&xid=3': { bytes: [0x3c, 0x68, 0x74, 0x6d] },
    })
    expect(await handleOnlineRequest('/__52java/download?id=12', html.value)).toEqual({ status: 415, body: { error: 'not_a_jar' } })
    expect(html.unlinked).toEqual(['/data/web/__downloads/java-12.jar'])
  })

  it('rejects an invalid game id before any request', async () => {
    const { value, requested } = deps({})
    expect(await handleOnlineRequest('/__52java/download?id=1;rm', value)).toEqual({ status: 400, body: { error: 'invalid_game_id' } })
    expect(requested).toEqual([])
  })

  it('downloads a flash.homes game by its hash and checks the SWF signature', async () => {
    const sha = 'a'.repeat(64)
    const detail = `<script>"propertyID":"sha256","value":"${sha}"</script><h1>Fruit</h1>`
    const ok = deps({ 'https://flash.homes/flash/AB-12': { body: detail } }, { status: 200, bytes: 10, head: [0x46, 0x57, 0x53] })
    expect(await handleOnlineRequest('/__flash/download/ab-12', ok.value)).toEqual({ status: 200, file: '/__downloads/flash-AB-12.swf', body: { name: 'Fruit' } })

    const bad = deps({ 'https://flash.homes/flash/AB-12': { body: detail } }, { status: 200, bytes: 10, head: [0x3c, 0x21, 0x64] })
    expect((await handleOnlineRequest('/__flash/download/AB-12', bad.value)).status).toBe(415)
  })

  it('answers one page of the flash.homes catalogue with its place in it', async () => {
    const { value, requested } = deps({ 'https://flash.homes/flash?q=a&page=2': { body: '<a href="/flash/AB-12"><span data-work-title>Fruit</span></a> 8,355 个作品 · 第 2 / 523 页' } })
    const result = await handleOnlineRequest('/__flash/catalog?query=a&page=2', value)
    expect(result).toMatchObject({ status: 200, body: { page: 2, pages: 523, total: 8355, games: [{ code: 'AB-12', name: 'Fruit' }] } })
    expect(requested).toEqual(['https://flash.homes/flash?q=a&page=2'])
  })

  it('answers the Homebrew Hub catalogue and saves a validated ROM', async () => {
    const gb = [0, 0, 0, 0, ...Array(0x10c).fill(0)]
    gb[0x104] = 0xce; gb[0x105] = 0xed; gb[0x106] = 0x66; gb[0x107] = 0x66
    const catalog = { results: 5, page_total: 1, page_current: 1, entries: [{ slug: 'demo', title: 'Demo', platform: 'GB', basepath: 'database-gb', developer: 'Maker', files: [{ filename: 'Demo.gb', playable: true, default: true }], screenshots: ['cover.png'] }] }
    const entry = { slug: 'demo', title: 'Demo', platform: 'GB', basepath: 'database-gb', files: [{ filename: 'Demo.gb', playable: true, default: true }] }
    const { value, written, requested } = deps({
      'https://hh3.gbdev.io/api/search?platform=GB&page=1&q=dem': { body: JSON.stringify(catalog) },
      'https://hh3.gbdev.io/api/entry/demo.json': { body: JSON.stringify(entry) },
      'https://hh3.gbdev.io/static/database-gb/entries/demo/Demo.gb': { bytes: gb },
    })
    const listed = await handleOnlineRequest('/__homebrew/catalog?platform=GB&query=dem', value)
    expect(listed).toMatchObject({ status: 200, body: { total: 5, games: [{ id: 'demo', name: 'Demo', file: 'Demo.gb', system: 'gb', core: 'mgba' }] } })
    const saved = await handleOnlineRequest('/__homebrew/download?slug=demo&file=Demo.gb', value)
    expect(saved).toEqual({ status: 200, file: '/__downloads/rom-demo-Demo.gb', body: { name: 'Demo' } })
    expect(written['/data/web/__downloads/rom-demo-Demo.gb']).toHaveLength(gb.length)

    const invalid = deps({
      'https://hh3.gbdev.io/api/entry/demo.json': { body: JSON.stringify(entry) },
      'https://hh3.gbdev.io/static/database-gb/entries/demo/Demo.gb': { bytes: [0, 0, 0, 0] },
    })
    expect(await handleOnlineRequest('/__homebrew/download?slug=demo&file=Demo.gb', invalid.value)).toEqual({ status: 415, body: { error: 'not_a_rom' } })
    expect(invalid.unlinked).toEqual(['/data/web/__downloads/rom-demo-Demo.gb'])
    expect((await handleOnlineRequest('/__homebrew/catalog?platform=SNES', value)).status).toBe(400)
    expect((await handleOnlineRequest('/__homebrew/download?slug=../x&file=Demo.gb', value)).status).toBe(400)
    expect(requested.filter((item) => item.includes('/api/entry/')))
      .toEqual(['https://hh3.gbdev.io/api/entry/demo.json'])
  })

  it('reports an upstream failure as 502 and an unknown path as 404', async () => {
    const { value } = deps({ 'https://flash.homes/flash': { status: 503 } })
    expect(await handleOnlineRequest('/__flash/catalog', value)).toEqual({ status: 502, body: { error: 'HTTP 503' } })
    expect((await handleOnlineRequest('/__other', value)).status).toBe(404)
  })
})
