import { describe, expect, it } from 'vitest'
import { flashCatalogPath, flashCatalogQuery, parseFlashArchiveCatalog, parseFlashArchiveGames } from '../src/flash/flashCatalog.js'

describe('Flash archive catalog parser', () => {
  it('extracts title and HTTPS artwork from the approved image host', () => {
    const games = parseFlashArchiveGames('<a href="/flash/ABCD-1234"><span data-work-cover><img src="https://screenshots.flash.homes/cover.webp"></span><span data-work-title><mark>Fruit</mark> Game</span></a>')
    expect(games).toHaveLength(1)
    expect(games[0]).toMatchObject({
      code: 'ABCD-1234',
      name: 'Fruit Game',
      coverUrl: 'https://screenshots.flash.homes/cover.webp',
    })
  })

  it('keeps games without artwork and rejects non-HTTPS or unapproved hosts', () => {
    const games = parseFlashArchiveGames([
      '<a href="/flash/NO-COVER"><span data-work-title>Plain</span></a>',
      '<a href="/flash/HTTP"><img src="http://screenshots.flash.homes/a.webp"><span data-work-title>HTTP</span></a>',
      '<a href="/flash/OTHER"><img src="https://example.com/a.webp"><span data-work-title>Other</span></a>',
    ].join(''))
    expect(games.map((game) => game.coverUrl)).toEqual([null, null, null])
  })

  it('reads where a page is in the catalogue, and asks upstream for the requested search and page', () => {
    const game = '<a href="/flash/ABCD-1234"><span data-work-title>Fruit</span></a>'
    expect(parseFlashArchiveCatalog(`<span class="a">244,612 个作品 · 第 2 / 15,289 页</span>${game}`)).toMatchObject({ page: 2, pages: 15289, total: 244612 })
    expect(parseFlashArchiveCatalog(game)).toMatchObject({ page: 1, pages: 1, total: 1 })
    const path = (search: string) => flashCatalogPath(flashCatalogQuery(new URLSearchParams(search)))
    expect([path(''), path('page=1'), path('query= 超级 玛丽 &page=3'), path('page=-1'), path('page=x')])
      .toEqual(['/flash', '/flash', `/flash?q=${encodeURIComponent('超级 玛丽')}&page=3`, '/flash', '/flash'])
  })
})
