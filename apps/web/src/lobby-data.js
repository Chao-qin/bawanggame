// What the lobby's pages list: the server's games, the online stores' catalogues and the games kept on this device.
import { shownText } from './names.js'
import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchArtwork, validArtwork } from './artwork.js'
import { fetchServerGames, SERVER_LISTS } from './games.js'
import { addFromFile, fillArtwork, list as listLocalFlash, remove as removeLocalFlash } from './localFlash.js'
import { addFromFile as addRomFile, gameFromRecord, list as listLocalRoms, remove as removeLocalRom } from './localRoms.js'
import { removeGameFlashSaves } from './runtime/flash-saves.js'
import { removeLibretroSavesFor } from './runtime/libretro-saves.js'
import { onlineAvailable, onlineFetch } from './online.js'
import { explain, readable } from './readable.js'

const CATALOG_TIMEOUT_MS = 30_000

/** `refresh()` of a list resolves once the list has been read again: whether that worked. */
function useWaiters() {
  const waiters = useRef([])
  return useRef({
    wait: () => new Promise((resolve) => waiters.current.push(resolve)),
    settle: (ok) => waiters.current.splice(0).forEach((resolve) => resolve(ok)),
  }).current
}

export function hasLocalJars() {
  return typeof window !== 'undefined' && window.LocalJars && typeof window.LocalJars.list === 'function'
}

/* A platform's list is read once per session: switching tabs then paints the games immediately instead of flashing
   the skeleton at every tab, and a 刷新 replaces the cached copy. The maps live at module scope, not in the hook,
   because each tab mounts its own Library. */
const serverLists = new Map()
const serverReads = new Map()

function readServerGames(kind, { force = false } = {}) {
  const source = SERVER_LISTS[kind]
  if (!source) return Promise.resolve([])
  if (!force && serverLists.has(kind)) return Promise.resolve(serverLists.get(kind))
  if (!force && serverReads.has(kind)) return serverReads.get(kind)
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), source.timeout)
  const read = fetchServerGames(kind, controller.signal)
    .then((games) => {
      const list = Array.isArray(games) ? games : []
      serverLists.set(kind, list)
      return list
    })
    .finally(() => {
      clearTimeout(timeout)
      // A forced read may have replaced this one already; only the entry still in the map may go.
      if (serverReads.get(kind) === read) serverReads.delete(kind)
    })
  serverReads.set(kind, read)
  return read
}

/** Reads every platform's list in the background so the first tap on a tab has data. Failures stay silent: the tab
 *  itself reports them when the player opens it. */
export function prefetchServerGames() {
  for (const kind of Object.keys(SERVER_LISTS)) readServerGames(kind).catch(() => {})
}

/** The server's games of one library tab; the Flash tab has none. */
export function useServerGames(kind) {
  const source = SERVER_LISTS[kind]
  const [state, setState] = useState(() => {
    const cached = source && serverLists.get(kind)
    return { loading: !!source && !cached, error: null, games: cached || [] }
  })
  const [tick, setTick] = useState(0)
  const { wait, settle } = useWaiters()
  useEffect(() => {
    if (!source) return undefined
    // Cached on mount: show it and skip the read. A refresh (tick) always reads again.
    if (tick === 0 && serverLists.has(kind)) {
      setState({ loading: false, error: null, games: serverLists.get(kind) })
      return undefined
    }
    let alive = true
    setState((current) => ({ ...current, loading: true, error: null }))
    readServerGames(kind, { force: tick > 0 })
      .then((games) => {
        if (!alive) return
        setState({ loading: false, error: null, games })
        settle(true)
      })
      .catch((e) => {
        if (!alive) return
        const reason = e?.aborted || /abort/i.test(String(e?.name)) ? '连接超时' : /^HTTP/.test(e.message) ? e.message : readable(e, '网络不可用')
        setState((current) => ({ loading: false, error: `服务器游戏列表加载失败（${reason}）` }))
        settle(false)
      })
    return () => { alive = false }
  }, [source, kind, tick])
  const refresh = () => {
    if (!source) return Promise.resolve(true)
    setTick((value) => value + 1)
    return wait()
  }
  return { ...state, games: Array.isArray(state.games) ? state.games : [], refresh }
}

/** The catalogue request for a given page. The store paths already carry the query/category. */
export function catalogPage(path, page) {
  return path + (path.includes('?') ? '&' : '?') + 'page=' + page
}

function catalogReason(error) {
  const aborted = error?.aborted || /abort/i.test(String(error?.name)) || /连接超时/.test(String(error?.message))
  if (aborted) return '连接超时'
  if (/^目录/.test(String(error?.message || ''))) return error.message
  return /^HTTP/.test(error?.message || '') ? error.message : readable(error, '网络不可用')
}

async function readCatalog(path, signal) {
  const response = await onlineFetch(path, signal)
  if (!response.ok) throw new Error('HTTP ' + response.status)
  const data = await response.json()
  // A proxy or a stale static file can answer with an object; an object has no games to append.
  if (!Array.isArray(data?.games) || data.games.some((game) => !(game?.id || game?.code))) {
    throw new Error('目录格式不正确')
  }
  return data
}

/** What identifies a game across two catalogue pages: both stores provide one of these on every entry. */
export const gameKeyOf = (game) => String(game?.id ?? game?.code ?? game?.file ?? '')

/** Entries that can be rendered, with duplicates inside one page dropped. An entry with no key cannot be compared. */
export function usableGames(list) {
  const seen = new Set()
  return (Array.isArray(list) ? list : []).filter((game) => {
    if (!game || typeof game !== 'object') return false
    const key = gameKeyOf(game)
    if (!key) return true
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

// The pages a store has shown so far. Leaving the lobby (a game, 设置, 公告) unmounts the store; this snapshot brings the
// same list back, so the remembered scroll position is restored against the same height instead of the first chunk.
const CATALOG_MEMORY = 'xiaochao.catalog.v1:'

function readCatalogMemory(base) {
  if (!globalThis.sessionStorage) return null
  try {
    const saved = JSON.parse(globalThis.sessionStorage.getItem(CATALOG_MEMORY + base) || 'null')
    if (!saved || saved.base !== base) return null
    const games = usableGames(saved.games)
    if (!games.length) return null
    return {
      base,
      games,
      page: Math.max(1, Number(saved.page) || 1),
      pages: Math.max(1, Number(saved.pages) || 1),
      total: saved.total ?? null,
    }
  } catch { return null }
}

function writeCatalogMemory(snapshot) {
  if (!globalThis.sessionStorage) return
  try { globalThis.sessionStorage.setItem(CATALOG_MEMORY + snapshot.base, JSON.stringify(snapshot)) } catch {}
}

/** The snapshot worth keeping for `base`, or null when the list still belongs to another query. */
export function catalogSnapshot(state, base) {
  if (state.base !== base || state.loading || state.page < 1 || !state.games.length) return null
  return { base, games: state.games, page: state.page, pages: state.pages, total: state.total }
}

/**
 * An online store's catalogue as an infinite list. Page 1 replaces the list; later pages append and keep the games that
 * already loaded. A page change (search/filter) resets; a refresh rereads page 1. `loadMore(true)` retries the last
 * failed page. A single in-flight request absorbs repeated sentinel callbacks.
 */
export function useInfiniteCatalog(base) {
  const online = onlineAvailable()
  const [state, setState] = useState(() => {
    const saved = online ? readCatalogMemory(base) : null
    return saved
      ? { ...saved, loading: false, loadingMore: false, error: null, moreError: null }
      : { base, games: [], page: 0, pages: 1, total: null, loading: online, loadingMore: false, error: null, moreError: null }
  })
  const [tick, setTick] = useState(0)
  const force = useRef(false)
  const generation = useRef(0)
  const moreController = useRef(null)
  const stateRef = useRef(state)
  stateRef.current = state
  const busy = useRef(false)
  // A store that has just been left is already in memory: the first effect must not replace it with page 1.
  const restored = useRef(state.games.length > 0)
  const baseRef = useRef(base)
  const { wait, settle } = useWaiters()

  useEffect(() => {
    generation.current += 1
    const gen = generation.current
    busy.current = false
    if (baseRef.current !== base) {
      baseRef.current = base
      // A pull-to-refresh for the old search must not keep spinning.
      settle(false)
    }
    if (!online) {
      setState({ base, games: [], page: 0, pages: 1, total: null, loading: false, loadingMore: false, error: null, moreError: null })
      settle(false)
      return undefined
    }
    if (restored.current) {
      restored.current = false
      return undefined
    }
    const same = stateRef.current.base === base
    setState((current) => same && current.base === base
      ? { ...current, loading: true, error: null, moreError: null, loadingMore: false }
      : { base, games: [], page: 0, pages: 1, total: null, loading: true, loadingMore: false, error: null, moreError: null })
    const controller = new AbortController()
    let timer = 0
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        controller.abort()
        reject(new Error('连接超时'))
      }, CATALOG_TIMEOUT_MS)
    })
    const url = catalogPage(base, 1) + (force.current ? '&refresh=1' : '')
    const refreshing = force.current
    force.current = false
    Promise.race([readCatalog(url, controller.signal), timeout])
      .then((data) => {
        if (gen !== generation.current) return
        if (refreshing && stateRef.current.base === base && stateRef.current.games.length) {
          // A refresh re-reads page 1 and updates those entries in place. The pages already on screen stay, so the
          // player keeps their chunks and their position instead of being sent back to the first one.
          setState((current) => {
            const fresh = usableGames(data.games)
            const updated = new Map(fresh.map((game) => [gameKeyOf(game), game]))
            const known = new Set(current.games.map(gameKeyOf))
            const games = current.games.map((game) => updated.get(gameKeyOf(game)) || game)
            const added = fresh.filter((game) => {
              const key = gameKeyOf(game)
              return !key || !known.has(key)
            })
            const pages = Math.max(1, Number(data.pages) || current.pages)
            return {
              ...current,
              games: added.length ? [...added, ...games] : games,
              page: Math.min(current.page, pages),
              pages,
              total: data.total ?? current.total,
              loading: false,
              loadingMore: false,
              error: null,
              moreError: null,
            }
          })
        } else {
          setState({ base, games: usableGames(data.games), page: Number(data.page) || 1, pages: Math.max(1, Number(data.pages) || 1), total: data.total ?? null, loading: false, loadingMore: false, error: null, moreError: null })
        }
        settle(true)
      })
      .catch((error) => {
        if (gen !== generation.current) return
        setState((current) => ({ ...current, loading: false, loadingMore: false, error: `商城目录加载失败（${catalogReason(error)}）` }))
        settle(false)
      })
      .finally(() => clearTimeout(timer))
    return () => {
      if (gen === generation.current) generation.current += 1
      clearTimeout(timer)
      controller.abort()
      moreController.current?.abort()
    }
  }, [online, base, tick])
  useEffect(() => () => settle(false), [settle])

  // A mount that restored a snapshot has no page-1 effect cleanup; abort the chunk request it may start on the way out.
  useEffect(() => () => {
    generation.current += 1
    moreController.current?.abort()
  }, [])

  // Keep the shown pages for the next visit; only a settled list that belongs to this query is worth remembering.
  useEffect(() => {
    if (!online) return
    const snapshot = catalogSnapshot(state, base)
    if (snapshot) writeCatalogMemory(snapshot)
  }, [online, base, state])

  const loadMore = useCallback((retry = false) => {
    const current = stateRef.current
    if (!online || current.base !== base || current.loading || current.error || current.loadingMore || busy.current) return
    if (!retry && current.moreError) return
    if (!(current.page > 0 && current.page < current.pages)) return
    busy.current = true
    const gen = generation.current
    const next = current.page + 1
    setState((value) => ({ ...value, loadingMore: true, moreError: null }))
    moreController.current?.abort()
    const controller = new AbortController()
    moreController.current = controller
    let timer = 0
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error('连接超时'))
        controller.abort()
      }, CATALOG_TIMEOUT_MS)
    })
    const clear = () => clearTimeout(timer)
    controller.signal.addEventListener('abort', clear, { once: true })
    Promise.race([readCatalog(catalogPage(base, next), controller.signal), timeout])
      .then((data) => {
        if (gen !== generation.current) return
        if (data.page != null && Number(data.page) !== next) throw new Error('目录返回了错误的页码')
        setState((value) => {
          const seen = new Set(value.games.map((game) => String(game.id ?? game.code ?? '')))
          const fresh = data.games.filter((game) => {
            const id = String(game.id ?? game.code)
            if (seen.has(id)) return false
            seen.add(id)
            return true
          })
          const reportedPage = Number(data.page) || next
          if (!fresh.length) return { ...value, pages: value.page, loadingMore: false, moreError: null }
          return {
            ...value,
            games: [...value.games, ...fresh],
            page: reportedPage,
            pages: Math.max(reportedPage, Number(data.pages) || value.pages),
            total: data.total ?? value.total,
            loadingMore: false,
            moreError: null,
          }
        })
      })
      .catch((error) => {
        if (gen !== generation.current) return
        setState((value) => ({ ...value, loadingMore: false, moreError: `加载更多失败（${catalogReason(error)}）` }))
      })
      .finally(() => {
        clear()
        controller.signal.removeEventListener('abort', clear)
        if (gen === generation.current) busy.current = false
      })
  }, [base, online])

  const hasMore = state.page > 0 && state.page < state.pages
  return {
    games: state.games,
    page: state.page,
    pages: state.pages,
    total: state.total,
    loading: state.loading,
    loadingMore: state.loadingMore,
    error: state.error,
    moreError: state.moreError,
    hasMore,
    offline: !online,
    loadMore,
    refresh: () => {
      if (!online) return Promise.resolve(false)
      force.current = true
      setTick((value) => value + 1)
      return wait()
    },
  }
}

/** Installs the files one after another; one that is installed already or no game does not stop the rest. */
async function addEach(files, add) {
  const result = { added: 0, duplicates: 0, failed: [] }
  for (const file of files) {
    try {
      await add(file)
      result.added += 1
    } catch (error) {
      if (error?.code === 'already_installed' || error?.code === 'already_exists') result.duplicates += 1
      else result.failed.push(`${file.name}：${explain(error, '文件损坏，或本机存储不可用', 'import')}`)
    }
  }
  return result
}

/** The JARs installed on this device; a new `version` (something was installed or removed) reads them again. */
export function useLocalJars(enabled, version) {
  const [games, setGames] = useState([])
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(enabled)
  const [tick, setTick] = useState(0)
  const { wait, settle } = useWaiters()

  useEffect(() => {
    if (!enabled) return
    // 等待 LocalJars 全局脚本就绪（index.html 里引入 /config/localjars.js）
    let alive = true
    const tries = 20
    let n = 0
    function poll() {
      if (!alive) return
      if (!hasLocalJars()) {
        if (n++ < tries) return setTimeout(poll, 250)
        setError('本机存储不可用，请重新打开后重试')
        setLoading(false)
        settle(false)
        return
      }
      window.LocalJars.list()
        .then((infos) => {
          if (!alive) return
          setError(null)
          setGames(
            (infos || []).map((info) => {
              const iconUrl = info.icon ? URL.createObjectURL(info.icon) : null
              return {
                kind: 'j2me',
                file: info.file,
                name: info.name || info.file,
                vendor: shownText(info.vendor),
                suiteName: info.suiteName,
                version: info.version,
                desc: '',
                size: info.data ? info.data.size : 0,
                iconUrl,
                sourceId: info.sourceId,
                local: true,
              }
            })
          )
          settle(true)
        })
        .catch((e) => {
          if (!alive) return
          setError(explain(e, '无法读取本机游戏，本机存储可能不可用或已被禁止', 'local games'))
          settle(false)
        })
        .finally(() => { if (alive) setLoading(false) })
    }
    poll()
    return () => {
      alive = false
    }
  }, [enabled, version, tick])

  useEffect(() => () => {
    for (const game of games) {
      if (game.iconUrl) URL.revokeObjectURL(game.iconUrl)
    }
  }, [games])

  function refresh() {
    if (!enabled) return Promise.resolve(true)
    if (error) {
      setError(null)
      setLoading(true)
    }
    setTick((t) => t + 1)
    return wait()
  }

  async function addFiles(files) {
    if (!hasLocalJars()) throw new Error('本机存储不可用，请重新打开后重试')
    return addEach(files, (file) => window.LocalJars.add(file))
  }

  return { games: Array.isArray(games) ? games : [], error, loading, addFiles, refresh }
}

export async function uninstallLocalGame(game) {
  if (game.kind === 'flash') {
    await removeLocalFlash(game.file)
    await removeGameFlashSaves(game).catch(() => {})
  } else if (game.kind === 'libretro') {
    await removeLocalRom(game.file)
    removeLibretroSavesFor(`local:${game.file}`)
  } else {
    if (!hasLocalJars()) throw new Error('本机存储不可用')
    const files = game.localFiles || [game.file]
    await window.LocalJars.removeGroup(files)
    for (const file of files) await window.LocalJars.clearData('local:' + file)
  }
}

// Records saved before names became generic carry their source site's name and a checksum.
const describeRecord = (text) => (/ · SHA-256 /.test(text || '') ? '' : text)

const artworkHealTried = new Set()

/** A Flash store install saved without its cover (for example one downloaded from a banner before the catalogue
 *  cover was carried through) gets its icon back the next time the library reads local games. */
async function healFlashArtwork(record) {
  if (validArtwork(record.artwork) || artworkHealTried.has(record.id)) return false
  const match = String(record.sourceUrl || record.dedupeKey || '').match(/\/__flash\/download\/([A-Za-z0-9-]+)/)
  const code = match?.[1]
  if (!code) return false
  artworkHealTried.add(record.id)
  let cover = record.coverUrl || ''
  if (!cover) {
    try {
      const query = new URLSearchParams({ query: String(record.name || code).slice(0, 120), page: '1' })
      const response = await onlineFetch('/__flash/catalog?' + query.toString())
      if (!response.ok) return false
      const body = await response.json()
      cover = (body?.games || []).find((item) => item?.code === code && item?.coverUrl)?.coverUrl || ''
    } catch (_) { return false }
  }
  if (!cover) return false
  const artwork = await fetchArtwork(cover).catch(() => undefined)
  if (!validArtwork(artwork)) return false
  try {
    await fillArtwork(record.id, artwork)
    return true
  } catch (_) { return false }
}

/** The SWF games installed on this device; `version` as in useLocalJars. */
export function useLocalFlash(enabled, version) {
  const [state, setState] = useState({ loading: enabled, error: null, skipped: 0, games: [] })
  const [tick, setTick] = useState(0)
  const { wait, settle } = useWaiters()

  useEffect(() => {
    if (!enabled) return
    let alive = true
    setState((current) => ({ ...current, loading: true, error: null }))
    listLocalFlash()
      .then(({ records, skipped }) => {
        if (!alive) return
        setState({
          loading: false,
          error: skipped ? `${skipped} 个本机游戏记录已损坏，没有列出` : null,
          skipped,
          games: records.map((record) => ({
            kind: 'flash',
            file: record.id,
            name: record.name,
            vendor: 'Flash',
            desc: describeRecord(record.description),
            size: record.size,
            iconUrl: validArtwork(record.artwork) ? URL.createObjectURL(record.artwork) : null,
            local: true,
            source: record.source,
            sourceUrl: record.sourceUrl,
            dedupeKey: record.dedupeKey,
            sha256: record.sha256,
          })),
        })
        settle(true)
        const missing = records.filter((record) => !validArtwork(record.artwork) && /\/__flash\/download\//.test(record.sourceUrl || record.dedupeKey || ''))
        if (missing.length) {
          Promise.all(missing.map((record) => healFlashArtwork(record))).then((results) => {
            if (alive && results.some(Boolean)) setTick((value) => value + 1)
          })
        }
      })
      .catch((error) => {
        if (!alive) return
        setState((current) => ({ ...current, loading: false, error: explain(error, '无法读取本机游戏，本机存储可能不可用或已被禁止', 'local games') }))
        settle(false)
      })
    return () => { alive = false }
  }, [enabled, version, tick])

  useEffect(() => () => {
    for (const game of state.games) if (game.iconUrl) URL.revokeObjectURL(game.iconUrl)
  }, [state.games])

  return {
    ...state,
    games: Array.isArray(state.games) ? state.games : [],
    addFiles: (files) => addEach(files, (file) => addFromFile(file, { name: file.name.replace(/\.swf$/i, '') })),
    refresh: () => {
      if (!enabled) return Promise.resolve(true)
      setTick((value) => value + 1)
      return wait()
    },
  }
}



/** ROMs installed in this browser: user-imported files and Homebrew Hub downloads. */
export function useLocalRoms(enabled, version) {
  const [state, setState] = useState({ loading: enabled, error: null, skipped: 0, games: [] })
  const [tick, setTick] = useState(0)
  const { wait, settle } = useWaiters()

  useEffect(() => {
    if (!enabled) return
    let alive = true
    setState((current) => ({ ...current, loading: true, error: null }))
    listLocalRoms()
      .then(({ records, skipped }) => {
        if (!alive) return
        setState({
          loading: false,
          error: skipped ? `${skipped} 个本机 ROM 记录已损坏，没有列出` : null,
          skipped,
          games: records.map(gameFromRecord),
        })
        settle(true)
      })
      .catch((error) => {
        if (!alive) return
        setState((current) => ({ ...current, loading: false, error: explain(error, '无法读取本机 ROM，本机存储可能不可用或已被禁止', 'local games') }))
        settle(false)
      })
    return () => { alive = false }
  }, [enabled, version, tick])

  return {
    ...state,
    games: Array.isArray(state.games) ? state.games : [],
    addFiles: (files) => addEach(files, (file) => addRomFile(file)),
    refresh: () => {
      if (!enabled) return Promise.resolve(true)
      setTick((value) => value + 1)
      return wait()
    },
  }
}

export function localJarName(name, id) {
  const base = String(name || id || 'game').replace(/[\\/:*?"<>|]+/g, '_').trim() || id || 'game'
  return base.toLowerCase().endsWith('.jar') ? base : base + '.jar'
}

export function gameKey(game) {
  if (game.identity) return game.identity
  return (game.local ? 'local:' : '') + game.kind + ':' + game.file
}

export function duplicateMessage(name) {
  return `已安装过「${name}」，无需重复安装`
}
