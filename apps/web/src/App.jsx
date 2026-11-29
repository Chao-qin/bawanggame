import { Button, Dialog, Input, Popup, TextArea } from 'antd-mobile'
import { AppstoreOutline, ArrowsAltOutline, CloseOutline, CompassOutline, LeftOutline, MoreOutline, MovieOutline, SetOutline, ShopbagOutline, ShrinkOutline } from 'antd-mobile-icons'
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useBlocker, useLocation, useNavigate, useParams } from 'react-router-dom'
import { recordPlay, fetchRecent, fetchPopular } from './cloud.js'
import { J2MEPlayer } from './runtime/J2MEPlayer.jsx'
import { MrpPlayer } from './runtime/MrpPlayer.jsx'
import { LocalRevivalPlayer } from './runtime/LocalRevivalPlayer.jsx'
import { FlashPlayer } from './runtime/FlashPlayer.jsx'
import { RuntimeFailure, RuntimeLoading } from './runtime/RuntimeStatus.jsx'
import { RuntimeSettingsSheet } from './runtime/RuntimeSettingsSheet.jsx'
import { RuntimeCapture, SchemeIcon, SchemeNotice, SchemePanel } from './runtime/SchemePanel.jsx'
import { SchemeContext, useSchemeSession } from './runtime/scheme-session.js'
import { useKeypadPrefs, useRuntimeOrientation, useViewportOrientation } from './runtime/RuntimeKeypad.jsx'
import { PrimaryNavigation } from './components/PrimaryNavigation.jsx'
import { InstallShortcutButton } from './components/InstallShortcutButton.jsx'
import { UpdateNotices } from './components/UpdateNotices.jsx'
import { DesktopSiteNotice } from './components/DesktopSiteNotice.jsx'
import { BrandMark, BrandWordmark } from './brand/Brand.jsx'
import { ThemeMenu } from './components/ThemeMenu.jsx'
import { ListHeading, ListView, SearchField, StatusBanner, usePaging } from './components/ListView.jsx'
import { filterGames } from './list.js'
import { fetchArtwork, validArtwork } from './artwork.js'
import { GameArtwork, LibraryGameEntry, RecentGameEntry, StoreGameEntry } from './components/GameEntry.jsx'
import { cleanupRuntimeArtifacts } from './runtime/cleanup.js'
import { installResponsiveContract } from './responsive.js'
import { addBundled, addFromFile, addFromUrl, fillArtwork, list as listLocalFlash, remove as removeLocalFlash } from './localFlash.js'
import { isEmbeddedHost, onlineAvailable, onlineFetch, onlineMode, onlineSourceUrl } from './online.js'
import { FLASH_GAMES, fetchServerGames, SERVER_LISTS } from './games.js'
import { useNativeBack } from './native-back.js'
import { useRemembered } from './remembered.js'
import { requestOrientation } from './orientation.js'
import { RUNTIME_SHEET_EVENT } from './runtime/KeypadPiece.jsx'
import { trackPlay } from './analytics.js'
import { readText, writeText } from './storage.js'

const KeyboardTestPage = lazy(() => import('./keyboard/KeyboardTestPage.jsx').then((module) => ({ default: module.KeyboardTestPage })))
const KeyboardSystemPage = lazy(() => import('./keyboard/KeyboardSystemPage.jsx').then((module) => ({ default: module.KeyboardSystemPage })))
const AdminPage = lazy(() => import('./admin/AdminPage.jsx').then((module) => ({ default: module.AdminPage })))

const TABS = [
  { id: 'j2me', label: 'J2ME', Icon: AppstoreOutline },
  { id: 'maopao', label: '冒泡社区', Icon: CompassOutline },
  { id: 'flash', label: 'Flash', Icon: MovieOutline },
  { id: 'flash-store', label: 'Flash 商城', Icon: ShopbagOutline },
  { id: 'store', label: '52java 商城', Icon: ShopbagOutline },
]

const TAB_IDS = new Set(TABS.map((item) => item.id))
const GAME_KINDS = new Set(['j2me', 'maopao', 'local-revival', 'flash'])
const FRAME_RUNTIME_KINDS = new Set(['j2me', 'maopao'])
export const RUNTIME_EXIT_MESSAGE = 'xiaochao:runtime-exit'
const RUNTIME_READY_MESSAGE = 'xiaochao:runtime-ready'
// The runtime frame owns the exit confirmation. When the user keeps playing, the parent must release the
// navigation it blocked, or every later back gesture is swallowed by a blocker that never resets.
const RUNTIME_CANCEL_EXIT_MESSAGE = 'xiaochao:runtime-cancel-exit'
const FRAME_TIMEOUT_MS = 30_000
const noopCleanup = () => {}
function routeForLibrary(tab) {
  return { type: 'library', tab: TAB_IDS.has(tab) ? tab : 'j2me' }
}

function routeForGame(game, tab) {
  return { type: 'play', tab: TAB_IDS.has(tab) ? tab : 'j2me', game }
}

function routePath(route) {
  if (route.type === 'keyboard-test') return '/test/keyboard'
  if (route.type === 'keyboard') return '/keyboard'
  if (route.type === 'admin') return '/admin'
  if (route.type === 'play') {
    const params = new URLSearchParams()
    params.set('tab', route.tab)
    params.set('name', route.game.name || route.game.file)
    if (route.game.local) params.set('local', '1')
    const suffix = params.toString()
    return '/play/' + encodeURIComponent(route.game.kind) + '/' + encodeURIComponent(route.game.file) + (suffix ? '?' + suffix : '')
  }
  return '/library/' + route.tab
}

function KeyboardIcon({ off = false }) {
  return <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
    <rect x="2.5" y="6" width="19" height="12" rx="2" />
    <path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M6 14h.01M18 14h.01M9 14h6" />
    {off && <path d="M4 4l16 16" />}
  </svg>
}

function fullscreenElement() {
  return document.fullscreenElement || document.webkitFullscreenElement || null
}

function exitFullscreen() {
  const exit = document.exitFullscreen || document.webkitExitFullscreen
  return typeof exit === 'function' ? Promise.resolve(exit.call(document)) : Promise.resolve()
}

function hasLocalJars() {
  return typeof window !== 'undefined' && window.LocalJars && typeof window.LocalJars.list === 'function'
}

/** The server's games of one library tab; the Flash tab has none. */
function useServerGames(kind) {
  const source = SERVER_LISTS[kind]
  const [state, setState] = useState({ loading: !!source, error: null, games: [] })
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!source) return undefined
    let alive = true
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), source.timeout)
    setState((current) => ({ ...current, loading: true, error: null }))
    fetchServerGames(kind, controller.signal)
      .then((games) => {
        if (alive) setState({ loading: false, error: null, games })
      })
      .catch((e) => {
        const reason = controller.signal.aborted ? '连接超时' : e.message || e
        if (alive) setState((current) => ({ ...current, loading: false, error: `服务器游戏列表加载失败（${reason}）` }))
      })
      .finally(() => clearTimeout(timeout))
    return () => {
      alive = false
      clearTimeout(timeout)
      controller.abort()
    }
  }, [source, kind, tick])
  return { ...state, refresh: () => setTick((value) => value + 1) }
}

/** An online store's catalogue page. Repeating the same request (刷新 / 重试) keeps the games already shown. */
function useOnlineCatalog(path) {
  const online = onlineAvailable()
  const [state, setState] = useState({ path, loading: online, error: null, data: {} })
  const [tick, setTick] = useState(0)
  const force = useRef(false)
  useEffect(() => {
    if (!online) return undefined
    let alive = true
    setState((current) => ({ path, loading: true, error: null, data: current.path === path ? current.data : { ...current.data, games: [] } }))
    const request = path + (force.current ? '&refresh=1' : '')
    force.current = false
    onlineFetch(request)
      .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json() })
      .then((data) => { if (alive) setState({ path, loading: false, error: null, data }) })
      .catch((e) => { if (alive) setState((current) => ({ ...current, loading: false, error: `商城目录加载失败（${e.message || e}）` })) })
    return () => { alive = false }
  }, [online, path, tick])
  return {
    loading: state.loading,
    error: state.error,
    offline: !online,
    games: state.data.games || [],
    data: state.data,
    refresh: () => { force.current = true; setTick((value) => value + 1) },
  }
}

function useLocalJars(enabled) {
  const [games, setGames] = useState([])
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(enabled)
  const [tick, setTick] = useState(0)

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
        setError('本机存储不可用（LocalJars 未加载）')
        setLoading(false)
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
                vendor: info.vendor || '',
                suiteName: info.suiteName,
                version: info.version,
                desc: '',
                size: info.data ? info.data.size : 0,
                iconUrl,
                local: true,
              }
            })
          )
        })
        .catch((e) => { if (alive) setError(String(e.message || e)) })
        .finally(() => { if (alive) setLoading(false) })
    }
    poll()
    return () => {
      alive = false
    }
  }, [enabled, tick])

  useEffect(() => () => {
    for (const game of games) {
      if (game.iconUrl) URL.revokeObjectURL(game.iconUrl)
    }
  }, [games])

  function refresh() {
    if (error) {
      setError(null)
      setLoading(true)
    }
    setTick((t) => t + 1)
  }

  async function addFiles(files) {
    if (!hasLocalJars()) throw new Error('LocalJars 未加载')
    let added = 0
    let duplicates = 0
    try {
      for (const file of files) {
        try {
          await window.LocalJars.add(file)
          added += 1
        } catch (error) {
          if (error.code !== 'already_installed') throw error
          duplicates += 1
        }
      }
      return { added, duplicates }
    } finally {
      if (added) refresh()
    }
  }

  return { games, error, loading, addFiles, refresh }
}

async function uninstallLocalGame(game) {
  if (game.kind === 'flash') {
    await removeLocalFlash(game.file)
  } else {
    if (!hasLocalJars()) throw new Error('浏览器本机存储不可用')
    const files = game.localFiles || [game.file]
    await window.LocalJars.removeGroup(files)
    for (const file of files) await window.LocalJars.clearData('local:' + file)
  }
}

function useLocalFlash(enabled) {
  const [state, setState] = useState({ loading: enabled, error: null, skipped: 0, games: [] })
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!enabled) return
    let alive = true
    setState((current) => ({ ...current, loading: true, error: null }))
    listLocalFlash()
      .then(({ records, skipped }) => {
        if (!alive) return
        setState({
          loading: false,
          error: skipped ? `${skipped} 个本机 Flash 记录已跳过` : null,
          skipped,
          games: records.map((record) => ({
            kind: 'flash',
            file: record.id,
            name: record.name,
            vendor: record.source === 'remote' ? '本机 · 在线来源' : '本机游戏',
            desc: record.description,
            size: record.size,
            iconUrl: validArtwork(record.artwork) ? URL.createObjectURL(record.artwork) : null,
            local: true,
            source: record.source,
            sourceUrl: record.sourceUrl,
            dedupeKey: record.dedupeKey,
          })),
        })
      })
      .catch((error) => {
        if (alive) setState((current) => ({ ...current, loading: false, error: String(error.message || error) }))
      })
    return () => { alive = false }
  }, [enabled, tick])

  useEffect(() => () => {
    for (const game of state.games) if (game.iconUrl) URL.revokeObjectURL(game.iconUrl)
  }, [state.games])

  return {
    ...state,
    refresh: () => setTick((value) => value + 1),
  }
}

function formatSize(n) {
  if (!n) return ''
  if (n >= 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB'
  return Math.max(1, Math.round(n / 1024)) + ' KB'
}

function localJarName(name, id) {
  const base = String(name || id || 'game').replace(/[\\/:*?"<>|]+/g, '_').trim() || id || 'game'
  return base.toLowerCase().endsWith('.jar') ? base : base + '.jar'
}

function gameKey(game) {
  if (game.identity) return game.identity
  return (game.local ? 'local:' : '') + game.kind + ':' + game.file
}

function duplicateMessage(name) {
  return `已安装过「${name}」，无需重复安装`
}

const HISTORY_ROW_SIZE = 12
const SHELL_ACTIONS_ID = 'app-shell-actions'

function GameRow({ title, items, onOpen }) {
  if (!items || items.length === 0) return null
  return (
    <section className="row">
      <h2 className="rowTitle">{title}</h2>
      <div className="rowScroll">
        {items.map((it) => (
          <RecentGameEntry key={gameKey(it)} game={it} onOpen={onOpen} />
        ))}
      </div>
    </section>
  )
}

function GameMenu({ game, onStart, onSelect, onRemove, onClose }) {
  const sheet = useRef(null)
  useNativeBack(Boolean(game), onClose)
  return (
    <Popup visible={!!game} onClose={onClose} closeOnMaskClick destroyOnClose
      afterShow={() => sheet.current?.focus()}
      className="gameMenu" maskClassName="optionBackdrop" bodyClassName="optionSheet">
      {game && <section ref={sheet} role="dialog" aria-modal="true" aria-label="游戏选项" tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key !== 'Tab') return
          const buttons = event.currentTarget.querySelectorAll('button')
          const target = event.shiftKey ? buttons[0] : buttons[buttons.length - 1]
          if (event.target !== target && !(event.shiftKey && event.target === event.currentTarget)) return
          event.preventDefault()
          const next = event.shiftKey ? buttons[buttons.length - 1] : buttons[0]
          next?.focus()
        }}>
        <div className="optionHead">
          <GameArtwork src={game.iconUrl} name={game.name} className="optionIcon" />
          <div className="optionTitle"><strong>{game.name}</strong><span>{[game.vendor, game.kind === 'j2me' ? (game.local ? '本机已安装' : '服务器提供') : game.local ? '本机游戏' : ''].filter(Boolean).join(' · ')}</span></div>
          <Button fill="none" className="iconButton" onClick={onClose} aria-label="关闭"><CloseOutline aria-hidden="true" /></Button>
        </div>
        <div className="optionBody">
          <Button className="optionButton" color="primary" onClick={() => { onStart(game); onClose() }}>启动</Button>
          {game.local && <Button className="optionButton" onClick={() => { onSelect(game); onClose() }}>选择</Button>}
          {game.local && <Button className="optionButton optionDanger" color="danger" fill="outline" onClick={() => { onRemove(game); onClose() }}>卸载</Button>}
        </div>
      </section>}
    </Popup>
  )
}

function Library({ kind, onPlay, onOpenStore }) {
  // 三个 hook 无条件调用，保证 hooks 顺序稳定；未命中的运行时返回空列表
  const server = useServerGames(kind)
  const localFlash = useLocalFlash(kind === 'flash')
  const local = useLocalJars(kind === 'j2me')
  const [query, setQuery] = useRemembered(`${kind}.query`, '')
  const [busy, setBusy] = useState(false)
  const [recent, setRecent] = useState([])
  const [popular, setPopular] = useState([])
  const [menuGame, setMenuGame] = useState(null)
  const [selectMode, setSelectMode] = useState(false)
  const [picked, setPicked] = useState(() => new Set())
  const [removing, setRemoving] = useState(false)
  const [notice, setNotice] = useState(null)
  const loading = server.loading || local.loading || localFlash.loading
  const failed = [server, local, localFlash].filter((source) => source.error)
  const settled = useRef(false)
  if (!loading) settled.current = true
  const javaGames = useMemo(() => {
    if (kind !== 'j2me') return []
    const groups = new Map()
    for (const game of [...local.games, ...server.games]) {
      const identity = window.LocalJars?.identity?.(game) || gameKey(game)
      const group = groups.get(identity)
      if (!group) groups.set(identity, { ...game, identity, localFiles: game.local ? [game.file] : [] })
      else if (game.local) group.localFiles.push(game.file)
    }
    return [...groups.values()]
  }, [kind, local.games, server.games])
  const localGames = kind === 'flash' ? localFlash.games : javaGames.filter((game) => game.local)
  const historySources = useMemo(() => {
    const entries = new Map()
    for (const game of [...local.games, ...server.games]) {
      const key = `${game.kind}:${game.local ? 'local' : 'server'}:${game.file}`
      if (!entries.has(key)) entries.set(key, game)
    }
    return entries
  }, [local.games, server.games])
  // Play history only records what was opened; the game itself comes from this tab's library, which says where it
  // lives (a browser-installed JAR is not on the server). Records of other tabs and of games no longer in the library
  // (uninstalled, or older records the library cannot place) are left out instead of opening a game that fails to load.
  // The rows are limited after this filtering, so other tabs' records do not crowd this tab's games out.
  const historyGames = (items) => {
    if (!settled.current) return []
    const seen = new Set()
    return items.flatMap((item) => {
      if (item.kind !== kind) return []
      const where = item.local === true ? ['local'] : item.local === false ? ['server'] : ['local', 'server']
      const game = where.map((place) => historySources.get(`${item.kind}:${place}:${item.file}`)).find(Boolean)
      // The same identity the library groups by: a JAR installed in the browser and on the server is one game. Only
      // the Java library groups that way (MRP hall games can share a name and vendor and still be different files).
      const key = game && ((kind === 'j2me' && window.LocalJars?.identity?.(game)) || gameKey(game))
      if (!game || seen.has(key)) return []
      seen.add(key)
      return [{ ...item, ...game }]
    }).slice(0, HISTORY_ROW_SIZE)
  }
  const selectedGames = localGames.filter((game) => picked.has(gameKey(game)))

  useEffect(() => {
    if (!menuGame) return undefined
    const opener = document.activeElement
    const close = (event) => event.key === 'Escape' && setMenuGame(null)
    window.addEventListener('keydown', close)
    return () => {
      window.removeEventListener('keydown', close)
      if (opener?.isConnected) opener.focus({ preventScroll: true })
    }
  }, [menuGame])

  function refreshHistory() {
    if (kind === 'flash') return
    fetchRecent(Infinity).then(setRecent)
    fetchPopular(Infinity).then(setPopular)
  }
  useEffect(refreshHistory, [kind])

  function handlePlay(g) {
    onPlay(g)
    if (g.kind !== 'flash') {
      recordPlay(g)
      refreshHistory()
    }
  }

  function exitSelection() {
    setSelectMode(false)
    setPicked(new Set())
  }

  useEffect(() => {
    if (!selectMode || removing) return undefined
    const close = (event) => {
      if (event.key === 'Escape') exitSelection()
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [selectMode, removing])

  function openGame(game) {
    if (removing) return
    if (!selectMode) {
      if (game.kind === 'j2me') {
        const original = (game.local ? local.games : server.games).find((entry) => entry.file === game.file)
        const identity = original && window.LocalJars?.identity?.(original)
        game = javaGames.find((entry) => entry.identity === identity) || game
      }
      setMenuGame(game)
      return
    }
    if (!game.local) return
    const key = gameKey(game)
    setPicked((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function selectGame(game) {
    setPicked(new Set([gameKey(game)]))
    setNotice(null)
    setSelectMode(true)
  }

  async function removeGames(targets, confirmation) {
    if (busy || removing || targets.length === 0 || !window.confirm(confirmation)) return
    setRemoving(true)
    setNotice(null)
    let failed = 0
    for (const game of targets) {
      try {
        await uninstallLocalGame(game)
      } catch (_) {
        failed += 1
      }
    }
    if (kind === 'flash') localFlash.refresh()
    else local.refresh()
    const removed = targets.length - failed
    setNotice({ text: `已卸载 ${removed} 款` + (failed ? `，${failed} 款卸载失败` : ''), failed })
    exitSelection()
    setRemoving(false)
  }

  const all = useMemo(
    () => (kind === 'flash' ? FLASH_GAMES.concat(localFlash.games) : kind === 'j2me' ? javaGames : server.games),
    [kind, server.games, javaGames, localFlash.games],
  )
  const games = useMemo(() => filterGames(all, query), [all, query])
  const searching = query.trim()
  const paging = usePaging(games, searching, kind)

  function handleUpload(e) {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    if (!files.length) return
    setBusy(true)
    setNotice(null)
    local
      .addFiles(files)
      .then(({ added, duplicates }) => {
        setNotice({ text: `已导入 ${added} 款，${duplicates} 款已安装过` })
      })
      .catch((err) => window.alert('导入失败：' + (err.message || err)))
      .finally(() => setBusy(false))
  }

  return (
    <section className="library">
      <ListHeading title={`${TABS.find((tab) => tab.id === kind)?.label}游戏库`}
        count={loading ? '加载中' : failed.length && !all.length ? '加载失败' : `${searching ? `找到 ${games.length} 款 · ` : ''}共 ${all.length} 款`} />
      <div className={kind === 'j2me' ? 'toolbar javaLibraryToolbar' : 'toolbar'}>
        <SearchField placeholder={kind === 'j2me' ? '搜索游戏' : '搜索游戏名或厂商'} value={query} onChange={setQuery} />
        {kind === 'j2me' && (
          <FilePicker fill="outline" accept=".jar" multiple onChange={handleUpload} disabled={busy || selectMode || removing}>
            {busy ? '导入中' : '添加'}
          </FilePicker>
        )}
        {kind === 'j2me' && (
          <Button size="small" fill="outline" disabled={busy || removing || (!selectMode && !localGames.length)} onClick={() => {
            if (selectMode) exitSelection()
            else setSelectMode(true)
          }}>{selectMode ? '取消' : '卸载'}</Button>
        )}
      </div>
      {notice && <StatusBanner tone={notice.failed ? 'error' : 'success'}>{notice.text}</StatusBanner>}
      {!selectMode && kind !== 'flash' && <GameRow title="🔥 大家都在玩" items={historyGames(popular)} onOpen={openGame} />}
      {!selectMode && kind !== 'flash' && <GameRow title="🕘 最近在玩" items={historyGames(recent)} onOpen={openGame} />}
      <ListView loading={loading} error={failed.map((source) => source.error).join('；')} onRetry={() => failed.forEach((source) => source.refresh())}
        items={paging.items} total={all.length} pager={paging.pager}
        empty={searching
          ? { title: `没有找到「${searching}」`, hint: '换个游戏名或厂商再试。', action: { label: '清除搜索', onClick: () => setQuery('') } }
          : kind === 'j2me'
            ? { title: '还没有游戏', hint: '点「添加」导入 JAR 文件，或到 52java 商城下载。', action: { label: '去 52java 商城', onClick: onOpenStore } }
            : { title: '还没有游戏', hint: '稍后刷新再看看。', action: { label: '刷新', onClick: server.refresh } }}>
        {(g) => (
          <LibraryGameEntry
            key={gameKey(g)}
            game={g}
            onOpen={openGame}
            selecting={selectMode}
            selected={selectMode && picked.has(gameKey(g))}
            disabled={removing || (selectMode && !g.local)}
          />
        )}
      </ListView>
      {selectMode && createPortal(<div className="selectBar" aria-label="已选游戏操作">
        <span role="status">已选 {selectedGames.length} 个</span>
        <Button color="danger" size="small" disabled={busy || removing || !selectedGames.length}
          onClick={() => removeGames(selectedGames, `卸载所选 ${selectedGames.length} 款游戏？这会删除本机副本及其存档。`)}>
          {removing ? '卸载中…' : kind === 'j2me' ? '批量卸载' : '卸载'}
        </Button>
        <Button size="small" disabled={removing} onClick={exitSelection}>取消</Button>
      </div>, document.getElementById(SHELL_ACTIONS_ID))}
      <GameMenu
        game={menuGame}
        onStart={handlePlay}
        onSelect={selectGame}
        onRemove={(game) => removeGames([game], game.kind === 'j2me' ? `卸载「${game.name}」的全部本机副本及存档？` : `卸载「${game.name}」？`)}
        onClose={() => setMenuGame(null)}
      />
    </section>
  )
}

function FilePicker({ children, fill, ...inputProps }) {
  const input = useRef(null)
  return (
    <>
      <Button className="upload" size="small" fill={fill} disabled={inputProps.disabled} onClick={() => input.current?.click()}>{children}</Button>
      <input {...inputProps} type="file" ref={input} hidden />
    </>
  )
}

function FlashStore({ onRefreshLibrary }) {
  const local = useLocalFlash(true)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [url, setUrl] = useState('')
  const [file, setFile] = useState(null)
  const [artworkFile, setArtworkFile] = useState(null)
  const [busy, setBusy] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [appliedQuery, setAppliedQuery] = useRemembered('flash-store.query', '')
  const [query, setQuery] = useState(appliedQuery)
  const [page, setPage] = useRemembered('flash-store.page', 1)
  const archive = useOnlineCatalog(`/__flash/catalog?${new URLSearchParams({ query: appliedQuery, page: String(page) })}`)
  const { pages = 1, total = 0 } = archive.data
  const added = useMemo(() => new Set(local.games.map((game) => game.dedupeKey)), [local.games])

  function search(value) {
    const next = value.trim()
    if (next === appliedQuery && archive.error) archive.refresh()
    setPage(1)
    setQuery(value)
    setAppliedQuery(next)
  }

  async function addArchiveGame(game) {
    setBusy(`archive:${game.code}`)
    setError('')
    setMessage('')
    try {
      const suffix = `/__flash/download/${encodeURIComponent(game.code)}`
      const downloadUrl = onlineSourceUrl(suffix)
      const installed = local.games.find((item) => item.dedupeKey === `url:${downloadUrl}`)
      if (installed) {
        if (!installed.iconUrl && game.coverUrl) {
          await fillArtwork(installed.file, await fetchArtwork(game.coverUrl))
          local.refresh()
          onRefreshLibrary()
        }
        setMessage(duplicateMessage(game.name))
        return
      }
      const detailResponse = await onlineFetch(`/__flash/detail/${encodeURIComponent(game.code)}`)
      if (!detailResponse.ok) throw new Error(`详情获取失败（HTTP ${detailResponse.status}）`)
      const detail = (await detailResponse.json()).game || game
      // The app host saves the SWF locally first; the record keeps the stable address as its source.
      const fetchBlob = onlineMode() === 'host' ? async () => {
        const response = await onlineFetch(suffix)
        if (!response.ok) throw new Error(`SWF 下载失败（HTTP ${response.status}）`)
        return response.blob()
      } : undefined
      await addFromUrl(downloadUrl, {
        name: detail.name,
        artwork: await fetchArtwork(detail.coverUrl || game.coverUrl),
        description: `Flash 保存计划 · SHA-256 ${detail.sha256 || '未提供'}`,
      }, undefined, fetchBlob)
      setMessage(`已加入「${detail.name}」，现在可以在 Flash 库中启动。`)
      local.refresh()
      onRefreshLibrary()
    } catch (cause) {
      if (cause.code === 'already_exists') setMessage(duplicateMessage(game.name))
      else setError(cause.message || String(cause))
    } finally {
      setBusy('')
    }
  }

  async function addBundledGame(game) {
    setBusy(game.file)
    setError('')
    setMessage('')
    try {
      await addBundled(game.file, { name: game.name, description: game.desc }, game.catalogId)
      setMessage(`已加入「${game.name}」，现在可以在 Flash 库中启动。`)
      local.refresh()
      onRefreshLibrary()
    } catch (cause) {
      if (cause.code === 'already_exists') {
        setMessage(duplicateMessage(game.name))
        local.refresh()
      } else setError(cause.message || String(cause))
    } finally {
      setBusy('')
    }
  }

  async function submit(event) {
    event.preventDefault()
    setBusy('custom')
    setError('')
    setMessage('')
    try {
      if (!name.trim()) throw new Error('请填写游戏名称')
      if (url.trim() && file) throw new Error('SWF 直链和本地文件只能选择一个')
      if (!url.trim() && !file) throw new Error('请填写 SWF 直链或选择本地文件')
      const metadata = { name, description, artwork: validArtwork(artworkFile) ? artworkFile : undefined }
      if (file) await addFromFile(file, metadata)
      else await addFromUrl(url, metadata)
      setMessage(`已加入「${name.trim()}」，现在可以在 Flash 库中启动。`)
      setName('')
      setDescription('')
      setUrl('')
      setFile(null)
      setArtworkFile(null)
      const input = document.getElementById('flash-file-input')
      if (input) input.value = ''
      const artworkInput = document.getElementById('flash-artwork-input')
      if (artworkInput) artworkInput.value = ''
      local.refresh()
      onRefreshLibrary()
    } catch (cause) {
      if (cause.code === 'already_exists') setMessage(duplicateMessage(name.trim()))
      else setError(cause.message || String(cause))
    } finally {
      setBusy('')
    }
  }

  return <section className="storePage">
    <ListHeading title="Flash 游戏商城" text="从 Flash 保存计划查找游戏并加入本机库。"
      count={archive.offline ? '' : archive.loading ? '加载中' : archive.error && !archive.games.length ? '加载失败' : `共 ${total.toLocaleString()} 款`}>
      <Button size="small" fill="outline" onClick={archive.refresh} disabled={archive.offline || archive.loading}>刷新目录</Button>
    </ListHeading>
    {local.error && <StatusBanner tone="error" onRetry={local.refresh}>{local.error}</StatusBanner>}
    {error && <StatusBanner tone="error">{error}</StatusBanner>}
    {message && <StatusBanner tone="success">{message}</StatusBanner>}
    <section className="flashArchiveSection">
      {!archive.offline && <form className="toolbar" onSubmit={(event) => { event.preventDefault(); search(query) }}>
        <SearchField placeholder="搜索游戏" value={query} onChange={setQuery} onSearch={search} onClear={() => search('')} />
        <Button size="small" fill="outline" type="submit">搜索</Button>
      </form>}
      <ListView grid="storeGrid" loading={archive.loading} error={archive.error} offline={archive.offline} onRetry={archive.refresh}
        items={archive.games} pager={{ page, pages, total, resetKey: appliedQuery, onChange: setPage }}
        empty={appliedQuery
          ? { title: `没有找到「${appliedQuery}」`, hint: '换个关键词再试。', action: { label: '清除搜索', onClick: () => search('') } }
          : { title: '目录暂时没有游戏', hint: '稍后刷新再看看。', action: { label: '刷新目录', onClick: archive.refresh } }}>
        {(game) => {
          const isAdded = added.has(`url:/__flash/download/${game.code}`) || local.games.some((item) => item.sourceUrl.includes(`/__flash/download/${game.code}`))
          return <StoreGameEntry key={game.code}
            cover={{ src: game.coverUrl, fallback: game.name }}
            title={game.name} metadata="Flash 保存计划" description={game.code}
            action={{ onClick: () => addArchiveGame(game), disabled: busy !== '' || local.loading, label: busy === `archive:${game.code}` ? '下载中…' : isAdded ? '已加入' : '加入' }} />
        }}
      </ListView>
    </section>
    <details className="flashAdvanced">
      <summary>添加本地或直链 SWF</summary>
      <p>直链需要允许跨域下载；本地文件只保存在当前设备。</p>
      <form className="flashImportFields" onSubmit={submit}>
        <label>游戏名称<Input className="field" placeholder="输入游戏名称" value={name} onChange={setName} aria-required="true" /></label>
        <label>SWF 直链<Input className="field" type="url" placeholder="https://…" value={url} onChange={setUrl} /></label>
        <label>游戏说明<TextArea className="field flashDescription" placeholder="选填" rows={2} value={description} onChange={setDescription} /></label>
        <FilePicker id="flash-file-input" accept=".swf,application/x-shockwave-flash" onChange={(event) => setFile(event.target.files?.[0] || null)}>{file ? file.name : '选择本地 SWF'}</FilePicker>
        <FilePicker id="flash-artwork-input" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" onChange={(event) => setArtworkFile(event.target.files?.[0] || null)}>{artworkFile ? artworkFile.name : '选择封面（可选）'}</FilePicker>
        <Button className="downloadButton" color="primary" size="small" type="submit" disabled={busy !== '' || local.loading}>{busy === 'custom' ? '加入中…' : '加入本机'}</Button>
      </form>
    </details>
    <section className="flashBundledSection"><h3>内置游戏</h3><div className="storeGrid">{FLASH_GAMES.map((game) => {
      const key = `catalog:${game.catalogId}`
      const isAdded = added.has(key)
      return <StoreGameEntry key={game.file} icon={game.name.charAt(0)} title={game.name}
        metadata={`内置目录 · ${formatSize(game.size)}`} description={game.desc}
        action={{ onClick: () => addBundledGame(game), disabled: busy !== '' || local.loading, label: busy === game.file ? '下载中…' : isAdded ? '已加入' : '加入本机' }} />
    })}</div></section>
  </section>
}

function Store({ onRefreshLibrary }) {
  const [appliedQuery, setAppliedQuery] = useRemembered('store.query', '')
  const [query, setQuery] = useState(appliedQuery)
  const [category, setCategory] = useRemembered('store.category', '')
  const [page, setPage] = useRemembered('store.page', 1)
  const params = new URLSearchParams({ page: String(page) })
  if (appliedQuery) params.set('query', appliedQuery)
  if (category) params.set('category', category)
  const store = useOnlineCatalog('/__52java/catalog?' + params)
  const { pages = 1, total = 0, siteUrl = 'https://java.52emu.cn' } = store.data
  const [busy, setBusy] = useState('')
  const [installed, setInstalled] = useState([])
  const [message, setMessage] = useState('')

  useEffect(() => {
    if (!hasLocalJars()) return undefined
    let active = true
    window.LocalJars.list().then((records) => {
      if (active) setInstalled(records)
    }).catch(() => {})
    return () => { active = false }
  }, [])

  function isInstalled(game, records = installed) {
    const id = String(game.id)
    const file = localJarName(game.name, id)
    return records.some((record) => record.sourceId === id || record.file === file)
  }

  async function download(game) {
    const id = String(game.id)
    setBusy(id)
    setMessage('')
    try {
      if (!hasLocalJars()) throw new Error('浏览器本机存储不可用')
      const records = await window.LocalJars.list()
      setInstalled(records)
      if (isInstalled(game, records)) {
        if (game.iconUrl && records.some((record) => record.sourceId === id && !record.sourceArtwork)) {
          if (await window.LocalJars.fillArtwork(id, await fetchArtwork(game.iconUrl))) {
            setInstalled(await window.LocalJars.list())
            onRefreshLibrary()
          }
        }
        setMessage(duplicateMessage(game.name))
        return
      }
      const response = await onlineFetch('/__52java/download?id=' + encodeURIComponent(id))
      if (!response.ok) {
        let message = '下载失败'
        try { message = (await response.json()).error || message } catch (_) {}
        throw new Error(message)
      }
      const blob = await response.blob()
      if (!blob.size) throw new Error('下载内容为空')
      const file = new File([blob], localJarName(game.name, id), { type: 'application/java-archive' })
      const record = await window.LocalJars.add(file, { sourceId: id, icon: await fetchArtwork(game.iconUrl) })
      setInstalled([...records, record])
      onRefreshLibrary()
    } catch (error) {
      if (error.code === 'already_installed') setMessage(duplicateMessage(game.name))
      else window.alert('下载失败：' + (error.message || error))
    }
    finally { setBusy('') }
  }
  function search(value) {
    const next = value.trim()
    if (next === appliedQuery && store.error) store.refresh()
    setPage(1)
    setQuery(value)
    setAppliedQuery(next)
  }
  function chooseCategory(value) {
    setPage(1)
    setCategory(value)
  }
  const filtered = appliedQuery || category
  return <section className="storePage">
    <ListHeading title="52java 游戏商城" text="从经典 Java 游戏目录直接加入本机库。"
      count={store.offline ? '' : store.loading ? '加载中' : store.error && !store.games.length ? '加载失败' : total != null ? `共 ${total.toLocaleString()} 款` : `共 ${pages} 页`}>
      {!store.offline && <div className="storeActions"><Button size="small" fill="outline" onClick={store.refresh} disabled={store.loading}>刷新目录</Button><a className="ghostButton" href={siteUrl} target="_blank" rel="noreferrer">打开原站 ↗</a></div>}
    </ListHeading>
    {!store.offline && <form className="toolbar storeFilters" onSubmit={(event) => { event.preventDefault(); search(query) }}>
      <SearchField placeholder="搜索游戏" value={query} onChange={setQuery} onSearch={search} onClear={() => search('')} />
      <Button size="small" fill="outline" type="submit">搜索</Button>
      <select className="categorySelect" value={category} onChange={(event) => chooseCategory(event.target.value)} aria-label="游戏分类">
        <option value="">全部分类</option><option value="1">角色</option><option value="2">动作</option><option value="3">益智</option><option value="4">策略</option><option value="5">射击</option><option value="7">冒险</option><option value="8">赛车</option><option value="9">棋牌</option><option value="10">养成</option><option value="11">经营</option><option value="12">飞行</option><option value="13">格斗</option><option value="14">体育</option>
      </select>
    </form>}
    {message && <StatusBanner tone="success">{message}</StatusBanner>}
    <ListView grid="storeGrid" loading={store.loading} error={store.error} offline={store.offline} onRetry={store.refresh}
      items={store.games} pager={{ page, pages, total, resetKey: `${appliedQuery}|${category}`, onChange: setPage }}
      empty={filtered
        ? { title: '没有匹配的游戏', hint: '换个关键词或分类再试。', action: { label: '清除筛选', onClick: () => { search(''); chooseCategory('') } } }
        : { title: '目录暂时没有游戏', hint: '稍后刷新再看看。', action: { label: '刷新目录', onClick: store.refresh } }}>
      {(game) => <StoreGameEntry key={game.id}
        cover={{ src: game.iconUrl, fallback: game.name }}
        title={game.name} metadata={`52java · ${game.plays.toLocaleString()} 次下载`} description="经典 Java 手机游戏"
        action={{ onClick: () => download(game), disabled: busy !== '', label: busy === String(game.id) ? '下载中…' : isInstalled(game) ? '已加入' : '加入库' }} />}
    </ListView>
  </section>
}

function Player({ game, onBack, onCancelBack, nativeBackSignal }) {
  const [confirming, setConfirming] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(() => Boolean(fullscreenElement()))
  const runtimeOrientation = useRuntimeOrientation()
  const [runtimeReadyFor, setRuntimeReadyFor] = useState('')
  // The toolbar's room follows the screen itself (mobile-ui.css): a landscape or fullscreen one starts with it collapsed.
  const viewportOrientation = useViewportOrientation()
  const toolbarRoom = isFullscreen ? 'fullscreen' : viewportOrientation
  const [toolbarChoice, setToolbarChoice] = useState(null)
  const phoneRuntime = game.kind === 'j2me' || game.kind === 'maopao'
  const keypadFamily = phoneRuntime ? 'phone' : game.kind === 'flash' ? 'flash' : null
  // The one 设置 sheet: the open tab, or null while closed. It reopens on the tab last shown.
  const [sheetTab, setSheetTab] = useState(null)
  const [lastSheetTab, setLastSheetTab] = useState(keypadFamily ? 'keypad' : 'emulator')
  // The key scheme quick panel and the 设置 sheet: one open at a time.
  const [schemesOpen, setSchemesOpen] = useState(false)
  const closeSchemes = useCallback(() => setSchemesOpen(false), [])
  const openSheet = useCallback((tab) => {
    setSchemesOpen(false)
    setSheetTab(tab)
    setLastSheetTab(tab)
  }, [])
  const closeSheet = useCallback(() => setSheetTab(null), [])
  const toggleSheet = () => (sheetTab ? closeSheet() : openSheet(lastSheetTab))
  const toggleSchemes = () => {
    closeSheet()
    setSchemesOpen((open) => !open)
  }
  const hasSettings = Boolean(keypadFamily) || game.kind === 'j2me'
  // The toolbar shows or hides the keypad at any time; the same choice as 设置 → 键盘 → 显示屏幕键盘.
  const schemes = useSchemeSession(game, runtimeOrientation)
  const [keypadPrefs, updateKeypadPrefs] = useKeypadPrefs(keypadFamily || 'phone', schemes)
  const toolbarCollapsed = toolbarChoice?.room === toolbarRoom ? toolbarChoice.collapsed : toolbarRoom !== 'portrait'
  const playerRef = useRef(null)
  const stageRef = useRef(null)
  const applyFullscreenRef = useRef(noopCleanup)
  const lastNativeBackSignal = useRef(nativeBackSignal)
  const runtimeCleanupRef = useRef(noopCleanup)
  const exitStartedRef = useRef(false)
  const settingsReady = game.kind === 'j2me' && runtimeReadyFor === game.file
  const registerRuntimeCleanup = useCallback((cleanup) => {
    runtimeCleanupRef.current = typeof cleanup === 'function' ? cleanup : noopCleanup
  }, [])
  // An antd Popup portalled to document.body lives outside the fullscreen element, so the browser hides it in
  // fullscreen. The runtime's overlay root sits inside .player and therefore stays visible in fullscreen too.
  const popupContainer = useCallback(() => (
    playerRef.current?.querySelector('.runtime-overlay-root') || document.body
  ), [])
  useEffect(() => {
    const mountOverlay = (node) => {
      if (!node) return node
      const root = playerRef.current?.querySelector('.runtime-overlay-root')
      if (root) root.append(node)
      else if (!node.isConnected) document.body.append(node)
      return node
    }
    window.__XIAOCHAO_RUNTIME_MOUNT_OVERLAY__ = mountOverlay
    return () => {
      if (window.__XIAOCHAO_RUNTIME_MOUNT_OVERLAY__ === mountOverlay) delete window.__XIAOCHAO_RUNTIME_MOUNT_OVERLAY__
    }
  }, [])
  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    let refitFrame = 0
    let refitting = false
    let viewportKey = ''
    const currentViewportKey = () => {
      const viewport = window.visualViewport
      return [window.innerWidth, window.innerHeight, viewport?.width || 0, viewport?.height || 0].join(':')
    }
    const requestRefit = (force = false) => {
      const nextKey = currentViewportKey()
      if (!force && nextKey === viewportKey) return
      viewportKey = nextKey
      if (refitFrame) return
      const schedule = window.requestAnimationFrame || ((callback) => window.setTimeout(callback, 0))
      refitFrame = schedule(() => {
        refitFrame = 0
        const refit = window.ScreenSetup?.refit
        if (typeof refit !== 'function') return
        refitting = true
        try { refit.call(window.ScreenSetup) } finally { refitting = false }
      })
    }
    const applyFullscreen = (active) => {
      document.body.classList.toggle('fullscreen-active', active)
      if (active) window.ScreenSetup?.lockOrientation?.()
      else window.ScreenSetup?.unlockOrientation?.()
      // A browser locks the screen orientation only in fullscreen: ask again for the current choice.
      const orientation = window.__XIAOCHAO_ORIENTATION__
      if (active && orientation) orientation.request(orientation.requested)
      requestRefit(true)
      setIsFullscreen(active)
      if (active && game.kind === 'flash') {
        playerRef.current?.querySelector('ruffle-player')?.focus({ preventScroll: true })
      }
    }
    const syncFullscreen = () => applyFullscreen(Boolean(fullscreenElement()))
    applyFullscreenRef.current = applyFullscreen
    syncFullscreen()
    const onViewportResize = () => { if (!refitting) requestRefit() }
    document.addEventListener('fullscreenchange', syncFullscreen)
    document.addEventListener('webkitfullscreenchange', syncFullscreen)
    window.addEventListener('xiaochao:viewportchange', onViewportResize)
    return () => {
      if (refitFrame) {
        const cancel = window.cancelAnimationFrame || window.clearTimeout
        cancel(refitFrame)
      }
      document.body.classList.remove('fullscreen-active')
      document.removeEventListener('fullscreenchange', syncFullscreen)
      document.removeEventListener('webkitfullscreenchange', syncFullscreen)
      window.removeEventListener('xiaochao:viewportchange', onViewportResize)
    }
  }, [])
  // The 「布局方向」 choice turns the whole app (orientation.js); 'auto' follows the device. J2ME asks from its
  // screen.js instead, where a game's own orientation wins over the choice. Leaving the game hands rotation back.
  const requestedOrientation = keypadFamily && game.kind !== 'j2me' ? keypadPrefs.layout : null
  useEffect(() => {
    if (requestedOrientation) requestOrientation(requestedOrientation)
  }, [requestedOrientation])
  useEffect(() => () => requestOrientation('auto'), [])
  // The floating keypad's menu opens the 设置 sheet on its keyboard or mapping tab.
  useEffect(() => {
    const open = (event) => { if (event.detail?.name === 'keypad' || event.detail?.name === 'mapping') openSheet(event.detail.name) }
    window.addEventListener(RUNTIME_SHEET_EVENT, open)
    return () => window.removeEventListener(RUNTIME_SHEET_EVENT, open)
  }, [openSheet])
  useEffect(() => {
    if (nativeBackSignal === lastNativeBackSignal.current) return
    lastNativeBackSignal.current = nativeBackSignal
    if (closeOverlay()) onCancelBack?.()
    else setConfirming(true)
  }, [nativeBackSignal])
  useEffect(() => () => {
    runtimeCleanupRef.current()
    if (fullscreenElement()) exitFullscreen().catch(() => {})
    cleanupRuntimeArtifacts()
  }, [])
  // What is open over the game closes before the game is left: the question to leave it would be under it.
  const closeOverlay = () => {
    if (playerRef.current?.querySelector('.adm-dialog')) Dialog.clear()
    else if (schemes?.capture) schemes.cancelCapture()
    else if (schemesOpen) closeSchemes()
    else if (sheetTab) closeSheet()
    else return false
    return true
  }
  const requestBack = useCallback(() => {
    if (!exitStartedRef.current) setConfirming(true)
  }, [])
  const toggleFullscreen = async () => {
    // The app already has the whole screen. The WebView's own fullscreen would move the page into another view and
    // reset the activity's orientation on the way in and out, so there only the layout changes.
    if (isEmbeddedHost()) return applyFullscreenRef.current(!isFullscreen)
    try {
      if (fullscreenElement()) await exitFullscreen()
      else if (playerRef.current?.requestFullscreen || playerRef.current?.webkitRequestFullscreen) {
        const request = playerRef.current.requestFullscreen || playerRef.current.webkitRequestFullscreen
        try {
          await request.call(playerRef.current, { navigationUI: 'hide' })
        } catch (_) {
          // Older Android WebViews reject the options object but still support
          // the fullscreen request itself.
          await request.call(playerRef.current)
        }
      }
    } catch (_) {}
  }
  // Ruffle only reads the keyboard while it has the focus, and gives none to keys sent to it: whatever took the focus on
  // the way (a toolbar button, a sheet) hands it back.
  const overlayOpen = Boolean(sheetTab) || schemesOpen || confirming
  const focusGame = useCallback(() => {
    if (game.kind === 'flash') playerRef.current?.querySelector('ruffle-player')?.focus({ preventScroll: true })
  }, [game.kind])
  const exit = async () => {
    if (exitStartedRef.current) return
    exitStartedRef.current = true
    if (game.kind === 'j2me' && window.myflushAll) {
      let timer
      try {
        await new Promise((resolve) => {
          timer = window.setTimeout(resolve, 1500)
          window.myflushAll(resolve)
        })
      } catch (_) {} finally { window.clearTimeout(timer) }
    }
    try { window.__XIAOCHAO_J2ME_CTX && window.__XIAOCHAO_J2ME_CTX.runtime.stop() } catch (_) {}
    try { runtimeCleanupRef.current() } catch (_) {}
    if (fullscreenElement()) exitFullscreen().catch(() => {})
    cleanupRuntimeArtifacts()
    setConfirming(false)
    onBack()
  }
  return (
    <SchemeContext.Provider value={schemes}>
    <div
      ref={playerRef}
      className={`player${toolbarCollapsed ? ' runtimePlayerToolbarCollapsed' : ''}`}
      data-runtime-orientation={runtimeOrientation}
    >
      <div className={toolbarCollapsed ? 'runtimeToolbar runtimeToolbarCollapsed' : 'runtimeToolbar'} role="toolbar" aria-label="游戏控制" onClick={(event) => {
        event.stopPropagation()
        // Not for a button pressed with the keyboard, which keeps its place in the toolbar.
        if (event.detail > 0 && !event.target.closest('[aria-haspopup]')) focusGame()
      }}>
        <Button className="runtimeToolbarToggle" onClick={() => setToolbarChoice({ room: toolbarRoom, collapsed: !toolbarCollapsed })} aria-expanded={!toolbarCollapsed} aria-label={toolbarCollapsed ? '展开游戏控制' : '收起游戏控制'} title={toolbarCollapsed ? '展开游戏控制' : '收起游戏控制'}><MoreOutline aria-hidden="true" /></Button>
          {!toolbarCollapsed && <div className="runtimeToolbarContent">
          <Button className="runtimeToolbarButton runtimeToolbarBack" onClick={requestBack} aria-label="返回大厅" title="返回大厅"><LeftOutline aria-hidden="true" /></Button>
          <strong className="runtimeGame" title={game.name || game.file}>{game.name || game.file}</strong>
          <span className="runtimeToolbarSpacer" />
          {keypadFamily && <Button className="runtimeToolbarButton runtimeToolbarIconButton" onClick={() => updateKeypadPrefs({ visible: !keypadPrefs.visible })} aria-pressed={keypadPrefs.visible} aria-label={keypadPrefs.visible ? '隐藏屏幕键盘' : '显示屏幕键盘'} title={keypadPrefs.visible ? '隐藏屏幕键盘' : '显示屏幕键盘'}><KeyboardIcon off={!keypadPrefs.visible} /></Button>}
          {schemes && <Button className="runtimeToolbarButton runtimeToolbarIconButton" onClick={toggleSchemes} aria-expanded={schemesOpen} aria-haspopup="dialog" aria-label={`按键方案：${schemes.scheme.name}`} title={`按键方案：${schemes.scheme.name}`}><SchemeIcon /></Button>}
          {hasSettings && <Button className="runtimeToolbarButton runtimeToolbarIconButton" onClick={toggleSheet} aria-expanded={Boolean(sheetTab)} aria-haspopup="dialog" aria-label="设置" title="设置"><SetOutline aria-hidden="true" /></Button>}
          <Button className="runtimeToolbarButton runtimeToolbarIconButton" onClick={toggleFullscreen} aria-label={isFullscreen ? '退出全屏' : '进入全屏'} title={isFullscreen ? '退出全屏' : '进入全屏'}>{isFullscreen ? <ShrinkOutline aria-hidden="true" /> : <ArrowsAltOutline aria-hidden="true" />}</Button>
        </div>}
      </div>
      <div ref={stageRef} className="playerStage">
        {game.kind === 'local-revival' ? <LocalRevivalPlayer onExit={requestBack} onCleanupReady={registerRuntimeCleanup} /> : game.kind === 'j2me' ? <J2MEPlayer game={game} onExit={requestBack} onReady={() => setRuntimeReadyFor(game.file)} /> : game.kind === 'flash' ? <FlashPlayer game={game} covered={overlayOpen} onCleanupReady={registerRuntimeCleanup} onExit={onBack} /> : <MrpPlayer game={game} onReady={() => setRuntimeReadyFor(game.file)} />}
      </div>
      <div className="runtime-overlay-root" />
      {/* While closed it keeps the last tab, so the content does not blank out during the closing slide. */}
      {hasSettings && <RuntimeSettingsSheet visible={Boolean(sheetTab)} tab={sheetTab || lastSheetTab} onTabChange={openSheet} onClose={closeSheet}
        getContainer={popupContainer} family={keypadFamily} runtime={game.kind} game={game.file} emulatorReady={settingsReady} />}
      {schemes && <>
        <SchemePanel visible={schemesOpen} onClose={closeSchemes} getContainer={popupContainer} game={game} onEdit={() => openSheet('mapping')} />
        <SchemeNotice />
        <RuntimeCapture container={popupContainer} />
      </>}
      {confirming && (
        <div className="exitConfirm" role="dialog" aria-modal="true" aria-label="退出当前游戏？">
          <div className="exitBox">
            <strong>退出当前游戏？</strong>
            <span>当前游戏进度可能尚未保存。</span>
            <div>
              <Button className="optionButton" onClick={() => { setConfirming(false); onCancelBack?.() }}>继续游戏</Button>
              <Button className="optionButton optionDanger" color="danger" fill="outline" onClick={exit}>退出游戏</Button>
            </div>
          </div>
        </div>
      )}
    </div>
    </SchemeContext.Provider>
  )
}

function useNativeBackRequest() {
  const [signal, setSignal] = useState(0)
  const request = useCallback(() => setSignal((value) => value + 1), [])
  return [signal, request]
}

export function isRuntimeFrame() {
  return window.frameElement?.classList.contains('runtimeFrame') && new URLSearchParams(window.location.search).get('runtime-frame') === '1'
}

export function RuntimeFramePage() {
  const { kind, '*': file = '' } = useParams()
  const location = useLocation()
  const query = new URLSearchParams(location.search)
  const [nativeBackSignal, requestBack] = useNativeBackRequest()
  const leave = useCallback(() => window.parent.postMessage(RUNTIME_EXIT_MESSAGE, window.location.origin), [])
  const keepPlaying = useCallback(() => window.parent.postMessage(RUNTIME_CANCEL_EXIT_MESSAGE, window.location.origin), [])
  const name = query.get('name') || file.split('/').pop() || file
  const local = query.get('local') === '1'
  // One object per game, not per render: the players boot the runtime when the game changes, and classic
  // runtime scripts cannot run twice in one document.
  const game = useMemo(() => (GAME_KINDS.has(kind) && file
    ? { kind, file, name, vendor: '', desc: '', size: 0, iconUrl: null, local }
    : null), [kind, file, name, local])

  useLayoutEffect(() => {
    const parent = window.parent
    window.__XIAOCHAO_RN_HOST__ = parent.__XIAOCHAO_RN_HOST__
    window.__XIAOCHAO_RESPONSIVE_INSETS__ = parent.__XIAOCHAO_RESPONSIVE_INSETS__
    const cleanup = installResponsiveContract()
    window.__XIAOCHAO_NATIVE_BACK_REQUEST__ = requestBack
    parent.postMessage(RUNTIME_READY_MESSAGE, window.location.origin)
    return () => {
      delete window.__XIAOCHAO_NATIVE_BACK_REQUEST__
      delete window.__XIAOCHAO_RN_HOST__
      cleanup()
    }
  }, [requestBack])

  return game && FRAME_RUNTIME_KINDS.has(game.kind)
    ? <Player game={game} nativeBackSignal={nativeBackSignal} onBack={leave} onCancelBack={keepPlaying} />
    : null
}

function RuntimeFrame({ route, nativeBackSignal, onBack, onCancelBack }) {
  const frame = useRef(null)
  const lastBackSignal = useRef(nativeBackSignal)
  const pendingBack = useRef(false)
  // The frame loads the whole app before its own loading screen can render; cover that time here.
  const [frameReady, setFrameReady] = useState(false)
  const [stalled, setStalled] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const url = new URL(window.location.href)
  url.searchParams.set('runtime-frame', '1')
  url.hash = routePath(route)

  useLayoutEffect(() => {
    const syncInsets = () => {
      const insets = window.__XIAOCHAO_RESPONSIVE_INSETS__
      if (insets) frame.current?.contentWindow?.__XIAOCHAO_RESPONSIVE_HOST__?.setInsets(insets)
    }
    const receive = (event) => {
      if (event.origin !== window.location.origin || event.source !== frame.current?.contentWindow) return
      if (event.data === RUNTIME_EXIT_MESSAGE) onBack()
      if (event.data === RUNTIME_CANCEL_EXIT_MESSAGE) onCancelBack?.()
      if (event.data === RUNTIME_READY_MESSAGE) {
        setFrameReady(true)
        syncInsets()
        event.source.focus()
        if (pendingBack.current) {
          pendingBack.current = false
          event.source.__XIAOCHAO_NATIVE_BACK_REQUEST__?.()
        }
      }
    }
    window.addEventListener('message', receive)
    window.addEventListener('xiaochao:hostinsets', syncInsets)
    return () => {
      window.removeEventListener('message', receive)
      window.removeEventListener('xiaochao:hostinsets', syncInsets)
    }
  }, [onBack, onCancelBack])

  // Removing the frame does not unmount the player inside it, so the app host's orientation is handed back here.
  useEffect(() => () => requestOrientation('auto'), [])

  useEffect(() => {
    if (lastBackSignal.current === nativeBackSignal) return
    lastBackSignal.current = nativeBackSignal
    let requestBack = null
    // A frame that failed to load is the browser's error page, which cannot be looked into.
    try { requestBack = frame.current?.contentWindow?.__XIAOCHAO_NATIVE_BACK_REQUEST__ } catch {}
    if (requestBack) requestBack()
    else if (stalled) onBack()
    else pendingBack.current = true
  }, [nativeBackSignal])

  useEffect(() => {
    if (frameReady) return undefined
    const timer = setTimeout(() => setStalled(true), FRAME_TIMEOUT_MS)
    return () => clearTimeout(timer)
  }, [frameReady, attempt])
  // Asked to leave while it was still loading: there is nobody in there to ask back.
  useEffect(() => {
    if (stalled && pendingBack.current) onBack()
  }, [stalled])
  const retry = () => {
    setStalled(false)
    setAttempt((value) => value + 1)
  }

  return <>
    <iframe key={attempt} ref={frame} className="runtimeFrame" title={route.game.name} src={url.href} allow="autoplay; fullscreen" />
    {!frameReady && <div className="runtimeFrameBoot">
      {stalled ? <RuntimeFailure message="模拟器没有响应，可能是网络断开了。" onAction={retry} onLeave={onBack} /> : <RuntimeLoading />}
    </div>}
  </>
}

export default function App() {
  useEffect(() => installResponsiveContract(), [])
  const location = useLocation()
  const params = useParams()
  const navigate = useNavigate()
  const query = new URLSearchParams(location.search)
  const routeType = location.pathname === '/test/keyboard'
    ? 'keyboard-test'
    : location.pathname === '/keyboard'
      ? 'keyboard'
    : location.pathname === '/admin'
      ? 'admin'
    : location.pathname.startsWith('/play/')
      ? 'play'
      : 'library'
  const tabParam = params.tab || query.get('tab') || readText('xiaochao-tab') || 'j2me'
  const tab = TAB_IDS.has(tabParam) ? tabParam : 'j2me'
  const gameFile = params['*'] || ''
  const gameName = query.get('name') || gameFile.split('/').pop() || gameFile
  const gameLocal = query.get('local') === '1'
  const gameKind = params.kind
  // Same object for the same game across renders (see RuntimeFramePage).
  const game = useMemo(() => (routeType === 'play' && GAME_KINDS.has(gameKind) && gameFile
    ? { kind: gameKind, file: gameFile, name: gameName, vendor: '', desc: '', size: 0, iconUrl: null, local: gameLocal }
    : null), [routeType, gameKind, gameFile, gameName, gameLocal])
  const route = routeType === 'play' && game
    ? routeForGame(game, query.get('tab') || tab)
    : routeType === 'keyboard-test'
      ? { type: 'keyboard-test' }
      : routeType === 'keyboard'
        ? { type: 'keyboard' }
        : routeType === 'admin'
          ? { type: 'admin' }
          : routeForLibrary(tab)
  const [nativeBackSignal, requestBack] = useNativeBackRequest()
  const mainRef = useRef(null)
  const libraryScroll = useRef(null)
  const playing = route.type === 'play'
  const keyboardTest = route.type === 'keyboard-test'
  const keyboardSystem = route.type === 'keyboard'
  const adminPage = route.type === 'admin'
  const directEntryStarted = useRef(false)
  const pendingDirectPlay = useRef(null)
  // Set while the app itself leaves a play route (exiting a game, or turning a direct link into lobby + game): only
  // navigations the user starts (back button, swipe, native back) go through the exit confirmation. Without it the
  // app's own exit was blocked and turned into another back request, so "退出游戏" never left the game.
  const exitingRef = useRef(false)
  const shouldBlock = useCallback(({ currentLocation, nextLocation }) =>
    !exitingRef.current && currentLocation.pathname.startsWith('/play/') && currentLocation.pathname !== nextLocation.pathname, [])
  const blocker = useBlocker(shouldBlock)

  useEffect(() => {
    if (!playing) exitingRef.current = false
  }, [playing])

  // One play per game entry, whichever document runs it (frame or app page); leaving the route ends it. A direct
  // link is not one yet: it is first turned into lobby + game entry (below), which then starts the play.
  const playedGame = location.state?.xiaochaoGameEntry ? game : null
  useEffect(() => (playedGame ? trackPlay(playedGame) : undefined), [playedGame])

  // Every lobby page starts at its top; the list a game was started from comes back where it was.
  const lobbyPage = playing ? null : keyboardSystem || adminPage ? route.type : tab
  useLayoutEffect(() => {
    if (!lobbyPage) {
      // The hidden lobby lets go of the focus now, not in the middle of the game's player taking it.
      mainRef.current.blur()
      return
    }
    mainRef.current.scrollTop = libraryScroll.current ?? 0
    libraryScroll.current = null
    // The page scrolls in here, not in the body: without the focus, page and arrow keys would scroll nothing.
    if (!document.activeElement || document.activeElement === document.body) mainRef.current.focus({ preventScroll: true })
  }, [lobbyPage])

  useEffect(() => {
    window.__XIAOCHAO_NATIVE_BACK_REQUEST__ = requestBack
    return () => {
      if (window.__XIAOCHAO_NATIVE_BACK_REQUEST__ === requestBack) delete window.__XIAOCHAO_NATIVE_BACK_REQUEST__
    }
  }, [requestBack])

  useEffect(() => {
    if (route.type === 'library') writeText('xiaochao-tab', route.tab)
  }, [route.type, route.tab])

  useEffect(() => {
    if (routeType === 'library' && params.tab !== tab) navigate(routePath(routeForLibrary(tab)), { replace: true })
  }, [navigate, params.tab, routeType, tab])

  useEffect(() => {
    if (blocker.state !== 'blocked') return
    requestBack()
  }, [blocker.state, requestBack])

  // A game opened by direct link gets a library entry beneath it, so back and exit land in the lobby. The
  // pending game lives in a ref, not in that entry's history state: state survives, and returning to the
  // entry later (back from the game) would launch the game again.
  useEffect(() => {
    if (route.type === 'play' && !location.state?.xiaochaoGameEntry && !directEntryStarted.current) {
      directEntryStarted.current = true
      pendingDirectPlay.current = routePath(route)
      // The app's own redirect, not the player leaving a game: without this the blocker stopped it, popped an exit
      // confirmation over a game that had not started, and the lobby navigation that followed relaunched the game.
      exitingRef.current = true
      navigate(routePath(routeForLibrary(route.tab)), { replace: true })
      return
    }
    if (route.type === 'library' && pendingDirectPlay.current) {
      const target = pendingDirectPlay.current
      pendingDirectPlay.current = null
      navigate(target, { state: { xiaochaoGameEntry: true, originTab: route.tab } })
    }
  }, [location.state, navigate, route])

  // Tabs replace rather than push: a back gesture leaves the lobby instead of walking through every tab visited.
  function switchTab(id) {
    const next = routeForLibrary(id)
    navigate(routePath(next), { replace: true })
    writeText('xiaochao-tab', id)
  }

  function startGame(game) {
    libraryScroll.current = mainRef.current.scrollTop
    const next = routeForGame(game, tab)
    navigate(routePath(next), { state: { xiaochaoGameEntry: true, originTab: tab } })
  }

  const leaveGame = useCallback(() => {
    // Once: a second request (double tap, a back gesture during the exit) would step back past the lobby.
    if (exitingRef.current) return
    const originTab = TAB_IDS.has(location.state?.originTab) ? location.state.originTab : tab
    const next = routeForLibrary(originTab)
    writeText('xiaochao-tab', next.tab)
    // The user's own back navigation is waiting at the blocker: let it through.
    if (blocker.state === 'blocked') return blocker.proceed()
    exitingRef.current = true
    // Entered from the lobby: step back to that entry instead of stacking a second lobby entry on top of it.
    if (location.state?.xiaochaoGameEntry) navigate(-1)
    else navigate(routePath(next), { replace: true })
  }, [blocker, location.state, navigate, tab])
  const cancelBlockedBack = useCallback(() => {
    if (blocker.state === 'blocked') blocker.reset()
  }, [blocker])

  const [libraryTick, setLibraryTick] = useState(0)
  const openKeyboard = () => navigate(routePath({ type: 'keyboard' }))
  const closeKeyboard = useCallback(() => {
    if (location.key !== 'default') navigate(-1)
    else navigate(routePath(routeForLibrary(tab)), { replace: true })
  }, [location.key, navigate, tab])

  return <>
    <div className="appShell" hidden={playing || keyboardTest}>
      <header className="header">
        <div className="headerBar">
          <div className="brand"><BrandMark /><div><h1><BrandWordmark /></h1><p className="brandTagline">老游戏，正当潮</p></div></div>
          <div className="headerActions" role="group" aria-label="快捷操作">
            <Button className="headerAction" fill="none" onClick={keyboardSystem ? closeKeyboard : openKeyboard} aria-pressed={keyboardSystem} aria-label="键盘：屏幕键盘、实体键盘与手柄设置">
              <KeyboardIcon /><span>键盘</span>
            </Button>
            <InstallShortcutButton />
            <ThemeMenu />
          </div>
        </div>
        <PrimaryNavigation items={TABS} activeId={keyboardSystem || adminPage ? null : tab} onSelect={switchTab} />
      </header>
      <main ref={mainRef} className="main" tabIndex={-1}>
        <DesktopSiteNotice />
        {/* Not on the admin page; returning to the lobby mounts it again and fetches what was just published. */}
        {!adminPage && <UpdateNotices popups={!playing && !keyboardTest} />}
        {keyboardSystem && <Suspense fallback={<StatusBanner tone="loading">加载中</StatusBanner>}><KeyboardSystemPage onBack={closeKeyboard} /></Suspense>}
        {adminPage && <Suspense fallback={<StatusBanner tone="loading">加载中</StatusBanner>}><AdminPage /></Suspense>}
        {!keyboardSystem && !adminPage && TABS.map((t) => (
          <div key={t.id} className="pane">
            {tab === t.id && (t.id === 'store' ? <Store key={t.id} onRefreshLibrary={() => setLibraryTick((value) => value + 1)} /> : t.id === 'flash-store' ? <FlashStore key={t.id} onRefreshLibrary={() => setLibraryTick((value) => value + 1)} /> : <Library key={t.id + libraryTick} kind={t.id} onPlay={startGame} onOpenStore={() => switchTab('store')} />)}
          </div>
        ))}
      </main>
      <div id={SHELL_ACTIONS_ID} className="appShellActions" />
    </div>
    {keyboardTest && <div className="scrollPage"><Suspense fallback={null}><KeyboardTestPage /></Suspense></div>}
    {playing && (FRAME_RUNTIME_KINDS.has(route.game.kind)
      ? <RuntimeFrame key={routePath(route)} route={route} nativeBackSignal={nativeBackSignal} onBack={leaveGame} onCancelBack={cancelBlockedBack} />
      : <Player game={route.game} nativeBackSignal={nativeBackSignal} onBack={leaveGame} onCancelBack={cancelBlockedBack} />)}
  </>
}
