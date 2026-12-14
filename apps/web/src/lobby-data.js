// What the lobby's pages list: the server's games, the online stores' catalogues and the games kept on this device.
import { shownText } from './names.js'
import { useEffect, useRef, useState } from 'react'
import { validArtwork } from './artwork.js'
import { fetchServerGames, SERVER_LISTS } from './games.js'
import { addFromFile, list as listLocalFlash, remove as removeLocalFlash } from './localFlash.js'
import { removeGameFlashSaves } from './runtime/flash-saves.js'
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

/** The server's games of one library tab; the Flash tab has none. */
export function useServerGames(kind) {
  const source = SERVER_LISTS[kind]
  const [state, setState] = useState({ loading: !!source, error: null, games: [] })
  const [tick, setTick] = useState(0)
  const { wait, settle } = useWaiters()
  useEffect(() => {
    if (!source) return undefined
    let alive = true
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), source.timeout)
    setState((current) => ({ ...current, loading: true, error: null }))
    fetchServerGames(kind, controller.signal)
      .then((games) => {
        if (!alive) return
        setState({ loading: false, error: null, games })
        settle(true)
      })
      .catch((e) => {
        const reason = controller.signal.aborted ? '连接超时' : /^HTTP/.test(e.message) ? e.message : readable(e, '网络不可用')
        if (!alive) return
        setState((current) => ({ ...current, loading: false, error: `服务器游戏列表加载失败（${reason}）` }))
        settle(false)
      })
      .finally(() => clearTimeout(timeout))
    return () => {
      alive = false
      clearTimeout(timeout)
      controller.abort()
    }
  }, [source, kind, tick])
  const refresh = () => {
    if (!source) return Promise.resolve(true)
    setTick((value) => value + 1)
    return wait()
  }
  return { ...state, refresh }
}

/** An online store's catalogue page. Repeating the same request (刷新 / 重试) keeps the games already shown. */
export function useOnlineCatalog(path) {
  const online = onlineAvailable()
  const [state, setState] = useState({ path, loading: online, error: null, data: {} })
  const [tick, setTick] = useState(0)
  const force = useRef(false)
  const { wait, settle } = useWaiters()
  useEffect(() => {
    if (!online) return undefined
    let alive = true
    setState((current) => ({ path, loading: true, error: null, data: current.path === path ? current.data : { ...current.data, games: [] } }))
    const request = path + (force.current ? '&refresh=1' : '')
    force.current = false
    const controller = new AbortController()
    let timer
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error('连接超时'))
        controller.abort()
      }, CATALOG_TIMEOUT_MS)
    })
    Promise.race([onlineFetch(request, controller.signal)
      .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json() }), timeout])
      .then((data) => {
        if (!alive) return
        setState({ path, loading: false, error: null, data })
        settle(true)
      })
      .catch((e) => {
        if (!alive) return
        setState((current) => ({ ...current, loading: false, error: `商城目录加载失败（${/^HTTP/.test(e.message) ? e.message : readable(e, '网络不可用')}）` }))
        settle(false)
      })
      .finally(() => clearTimeout(timer))
    return () => {
      alive = false
      clearTimeout(timer)
      controller.abort()
    }
  }, [online, path, tick])
  return {
    loading: state.loading,
    error: state.error,
    offline: !online,
    games: state.data.games || [],
    data: state.data,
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

  return { games, error, loading, addFiles, refresh }
}

export async function uninstallLocalGame(game) {
  if (game.kind === 'flash') {
    await removeLocalFlash(game.file)
    await removeGameFlashSaves(game).catch(() => {})
  } else {
    if (!hasLocalJars()) throw new Error('本机存储不可用')
    const files = game.localFiles || [game.file]
    await window.LocalJars.removeGroup(files)
    for (const file of files) await window.LocalJars.clearData('local:' + file)
  }
}

// Records saved before names became generic carry their source site's name and a checksum.
const describeRecord = (text) => (/ · SHA-256 /.test(text || '') ? '' : text)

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
            vendor: '',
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
    addFiles: (files) => addEach(files, (file) => addFromFile(file, { name: file.name.replace(/\.swf$/i, '') })),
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
