// One search over three places a game can come from: this device, the platform catalogues the lobby loads, and the
// two stores. The page shows them apart, so 「本机」 never reads like 「商城」.
import { useEffect, useState } from 'react'
import { shownText } from './names.js'
import { onlineAvailable, onlineFetch } from './online.js'

/** Short platform names, for a result's label under its cover. */
export const SHORT_PLATFORM = Object.freeze({ j2me: 'Java', maopao: '冒泡', flash: 'Flash', html5: 'HTML5', libretro: '经典主机', 'local-revival': 'MRP' })

/** Every word of a game a search may answer on: its name, maker, description and file. */
const searchable = (game) => [game?.name, shownText(game?.vendor), game?.desc, game?.file].filter(Boolean).join(' ').toLowerCase()

/** 4: the name is the query; 3: it starts with it; 2: it contains it; 1: another field does; 0: no match. */
export function matchScore(game, query) {
  const needle = String(query || '').trim().toLowerCase()
  if (!needle) return 0
  const name = String(game?.name || '').toLowerCase()
  if (name === needle) return 4
  if (name.startsWith(needle)) return 3
  if (name.includes(needle)) return 2
  return searchable(game).includes(needle) ? 1 : 0
}

/** The games that match, best first, split by whether this device already has them. */
export function searchGames(games, query) {
  const rows = []
  for (const game of games || []) {
    const score = matchScore(game, query)
    if (score) rows.push({ game, score })
  }
  rows.sort((a, b) => b.score - a.score || String(a.game?.name || '').localeCompare(String(b.game?.name || ''), 'zh-Hans-CN'))
  const found = { local: [], online: [] }
  for (const { game } of rows) (game.local === true ? found.local : found.online).push(game)
  return found
}

const KILOBYTE = 1024

/** How a store's answer becomes result rows. Each store names games its own way; the search does not care which. */
export const STORE_SEARCH = Object.freeze({
  'flash-store': {
    label: 'Flash 商城',
    path: (query) => `/__flash/catalog?${new URLSearchParams({ query, page: '1' })}`,
    read: (body) => (Array.isArray(body?.games) ? body.games : []).map((game) => ({
      id: String(game?.code || ''),
      name: String(game?.name || ''),
      meta: Number(game?.size) > 0 ? `${Math.max(1, Math.round(Number(game.size) / KILOBYTE))} KB` : 'Flash 小游戏',
      coverUrl: typeof game?.coverUrl === 'string' ? game.coverUrl : null,
    })),
    total: (body) => Number(body?.total) || null,
  },
  store: {
    label: 'Java 商城',
    path: (query) => `/__52java/catalog?${new URLSearchParams({ query, page: '1' })}`,
    read: (body) => (Array.isArray(body?.games) ? body.games : []).map((game) => ({
      id: String(game?.id || ''),
      name: String(game?.name || ''),
      meta: Number(game?.plays) > 0 ? `${Number(game.plays).toLocaleString()} 次下载` : 'Java 游戏',
      coverUrl: null,
    })),
    total: (body) => Number(body?.total) || null,
  },
})

/** One store's answer as rows, without the entries that name no game. */
export function readStoreGames(id, body) {
  const source = STORE_SEARCH[id]
  if (!source) return { games: [], total: null }
  const games = source.read(body).filter((game) => game.id && game.name)
  return { games, total: source.total(body) || games.length }
}

const STORE_PAUSE_MS = 350

/** What both stores answer for this query: asked once per term, after a short pause, and abandoned when it changes. */
export function useStoreSearch(query) {
  const term = String(query || '').trim()
  const [state, setState] = useState({ term: '', loading: false, offline: false, groups: [] })
  useEffect(() => {
    if (!term) {
      setState({ term: '', loading: false, offline: false, groups: [] })
      return undefined
    }
    if (!onlineAvailable()) {
      setState({ term, loading: false, offline: true, groups: [] })
      return undefined
    }
    let alive = true
    const controller = new AbortController()
    const timer = setTimeout(() => {
      setState({ term, loading: true, offline: false, groups: [] })
      const ask = async ([id, source]) => {
        try {
          const response = await onlineFetch(source.path(term), controller.signal)
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          const { games, total } = readStoreGames(id, await response.json())
          return { id, label: source.label, games, total, failed: false }
        } catch (error) {
          // A query the user replaced is not a failure to show.
          return { id, label: source.label, games: [], total: null, failed: error?.name !== 'AbortError', cancelled: error?.name === 'AbortError' }
        }
      }
      Promise.all(Object.entries(STORE_SEARCH).map(ask)).then((groups) => {
        if (!alive) return
        setState({ term, loading: false, offline: false, groups: groups.filter((group) => !group.cancelled) })
      })
    }, STORE_PAUSE_MS)
    return () => {
      alive = false
      clearTimeout(timer)
      controller.abort()
    }
  }, [term])
  return state
}

export const STORE_SEARCH_EVENT = 'xiaochao:store-search'
const pending = new Map()

/** Ask a store tab to run `query`. A tab that is not mounted yet takes the request when it opens. */
export function requestStoreSearch(id, query) {
  const value = String(query || '')
  pending.set(id, value)
  globalThis.window?.dispatchEvent?.(new CustomEvent(STORE_SEARCH_EVENT, { detail: { id, query: value } }))
}

/** The query waiting for that store, once. */
export function takeStoreSearch(id) {
  if (!pending.has(id)) return null
  const value = pending.get(id)
  pending.delete(id)
  return value
}