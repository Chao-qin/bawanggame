// One search over three places a game can come from: this device, the platform catalogues the lobby loads, and the
// online stores. The page shows them apart, so 「本机」 never reads like 「商城」.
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

/** Classic console store channels share one upstream API, one platform per tab. */
const HOMEBREW_STORES = [
  ['nes', 'NES (FC) 商城', 'NES'],
  ['gb', 'GB 商城', 'GB'],
  ['gbc', 'GBC 商城', 'GBC'],
  ['gba', 'GBA 商城', 'GBA'],
]

const homebrewStore = ([, label, platform]) => ({
  label,
  path: (query) => `/__homebrew/catalog?${new URLSearchParams({ platform, query, page: '1' })}`,
  read: (body) => (Array.isArray(body?.games) ? body.games : []).map((game) => ({
    id: String(game?.slug || game?.id || ''),
    name: String(game?.name || game?.title || ''),
    meta: [game?.license ? `授权 ${game.license}` : '授权未注明', game?.developer].filter(Boolean).join(' · '),
    coverUrl: typeof game?.coverUrl === 'string' ? game.coverUrl : null,
  })),
  total: (body) => Number(body?.total) || null,
})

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
  ...Object.fromEntries(HOMEBREW_STORES.map((entry) => [entry[0], homebrewStore(entry)])),
})

/** One store's answer as rows, without the entries that name no game. `total` is null when the store does not say
 *  how many it has; `pages` then says how far the list goes instead of pretending the first page is everything. */
export function readStoreGames(id, body) {
  const source = STORE_SEARCH[id]
  if (!source) return { games: [], total: null, pages: 1 }
  const games = source.read(body).filter((game) => game.id && game.name)
  return { games, total: source.total(body), pages: Math.max(1, Number(body?.pages) || 1) }
}

/** A store that never answers is a failure after `deadlineMs`, whichever transport is under it: the app's host
 *  request ignores a browser AbortSignal, so the wait itself has to end. */
function withDeadline(promise, deadlineMs) {
  let timer
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error('store search timed out'), { name: 'TimeoutError' })), deadlineMs)
  })
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer))
}

/** Every store's answer to one term. Each store fails on its own, so one broken catalogue never hides the other. */
export async function askStores(term, { fetchImpl = onlineFetch, signal, deadlineMs = 12_000, shouldCancel = (error) => error?.name === 'AbortError' } = {}) {
  const ask = async ([id, source]) => {
    try {
      const response = await withDeadline(Promise.resolve(fetchImpl(source.path(term), signal)), deadlineMs)
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const body = await response.json()
      if (!Array.isArray(body?.games)) throw new Error('Invalid catalogue response')
      const { games, total, pages } = readStoreGames(id, body)
      return { id, label: source.label, games, total, pages, failed: false, cancelled: false }
    } catch (error) {
      // A query the player replaced is not a failure to show; one that timed out is.
      return { id, label: source.label, games: [], total: null, pages: 1, failed: true, cancelled: shouldCancel(error) }
    }
  }
  const groups = await Promise.all(Object.entries(STORE_SEARCH).map(ask))
  return groups.filter((group) => !group.cancelled)
}

/** A first page can establish an exact total, a lower bound, or no result yet. */
export function deriveStoreSummary({ term, loading, offline, groups }, query) {
  const pending = Boolean(query && (term !== query || loading))
  const unavailable = !pending && offline
  const answers = pending || unavailable ? [] : groups
  const failed = answers.some((group) => group.failed)
  const count = answers.reduce((sum, group) => sum + (group.failed ? 0 : group.total ?? group.games.length), 0)
  const known = answers.length === Object.keys(STORE_SEARCH).length && !failed
    && answers.every((group) => group.total != null || group.pages === 1)
  const label = known ? String(count) : count > 0 ? count + '+' : '—'
  return { pending, offline: unavailable, failed, count, known, label }
}

const STORE_PAUSE_MS = 350
const STORE_TIMEOUT_MS = 12_000

/** What both stores answer for this query: asked once per term, after a short pause, abandoned when the term changes,
 *  and given up on after `STORE_TIMEOUT_MS`. `retry` asks again. */
export function useStoreSearch(query) {
  const term = String(query || '').trim()
  const [tick, setTick] = useState(0)
  const [connected, setConnected] = useState(() => globalThis.navigator?.onLine !== false)
  useEffect(() => {
    const update = () => setConnected(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])
  const [state, setState] = useState({ term: '', loading: false, offline: false, groups: [] })
  useEffect(() => {
    if (!term) {
      setState({ term: '', loading: false, offline: false, groups: [] })
      return undefined
    }
    if (!connected || !onlineAvailable()) {
      setState({ term, loading: false, offline: true, groups: [] })
      return undefined
    }
    let alive = true
    const controller = new AbortController()
    const pause = setTimeout(() => {
      setState({ term, loading: true, offline: false, groups: [] })
      askStores(term, { signal: controller.signal, deadlineMs: STORE_TIMEOUT_MS })
        .then((groups) => { if (alive) setState({ term, loading: false, offline: false, groups }) })
    }, STORE_PAUSE_MS)
    return () => {
      alive = false
      clearTimeout(pause)
      controller.abort()
    }
  }, [term, tick, connected])
  return { ...state, retry: () => {
    setState({ term, loading: true, offline: false, groups: [] })
    setTick((value) => value + 1)
  } }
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